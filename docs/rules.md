# call-gauge rules (as of 2026-12-15)

Each rule says what call-gauge looks for, why it matters, and where the fact comes from. The sources were read on 2026-12-15. xAI changes its API often, so check the source when a rule matters to you. [xai-docs-watch](https://github.com/proofgauge/xai-docs-watch) follows the xAI docs for changes.

**How call-gauge reads code:** it reads text. It finds xAI calls (`chat.completions.create(…)`, `responses.create(…)`, the xAI SDK's `chat.create(…)`, the Vercel AI SDK's `generateText(…)` / `streamText(…)` with `xai(…)`, and raw HTTP to `/v1/chat/completions` or `/v1/responses`) and looks at the arguments inside the call. For raw HTTP (curl, `fetch`, `requests.post`) it looks at the lines around the URL, so those results are approximate. A request built in another file, or from variables, can be missed.

A file counts as "uses xAI" when it mentions `api.x.ai`, `XAI_API_KEY`, the xAI SDK, `@ai-sdk/xai`, `langchain-xai` or a quoted `grok-<digit>` model ID. Calls in other files (for example plain OpenAI code) are not checked. Model IDs and keys are checked in every file.

| Rule | Level | What it finds | Source |
|---|---|---|---|
| CG001 | FAIL | A model ID that is no longer served: `grok-build-0.1` (end of life 2026-11-19). | [Release notes](https://docs.grok.com/developers/release-notes) |
| CG002 | WARN | A retired model ID that still answers, but is served by another model at that model's price: `grok-3`, `grok-4-0709`, `grok-4-fast-(non-)reasoning`, `grok-4-1-fast-(non-)reasoning` → `grok-4.3` ($1.25 / $2.50 per 1M tokens); `grok-imagine-image-pro`, `grok-imagine-image-quality` → `grok-imagine-image-2.0` low quality; `grok-voice-2.0` (deprecated), `grok-voice-transcribe-1.0` → 2.0. `grok-code-fast-1` was routed to `grok-build-0.1`, which then reached end of life; what it does now is not documented. | [May 15 retirement](https://docs.grok.com/developers/migration/may-15-retirement), [Release notes](https://docs.grok.com/developers/release-notes) |
| CG010 | FAIL | `search_parameters` / `searchParameters` / `SearchParameters(…)` (Live Search). Requests with it fail with 410 Gone ("Live search is deprecated. Please switch to the Agent Tools API"). Use the `web_search` / `x_search` tools. | [Vercel AI SDK change that removed it](https://github.com/vercel/ai/commit/23f9d72fb0ae60f0bb9d635b6857174f94cbed5d), [Web search tool](https://docs.grok.com/developers/tools/web-search) |
| CG020 | FAIL | `presence_penalty` / `frequency_penalty` on Chat Completions: not supported by current Grok models, HTTP 400. | [Reasoning](https://docs.grok.com/developers/model-capabilities/text/reasoning) |
| CG021 | FAIL / WARN | `stop` on Chat Completions with a reasoning model (HTTP 400). FAIL when the model is known to reason (`grok-4.7`, `grok-4.6`, `grok-4.5`, `grok-4.3` unless effort is `none`, `grok-4.20-0309-reasoning`, `grok-4.20-multi-agent`); WARN when the model cannot be read from the call. | [Reasoning](https://docs.grok.com/developers/model-capabilities/text/reasoning) |
| CG022 | WARN | A reasoning-effort value that is not in the documented table for that model (for example `"none"` on `grok-4.7`, where reasoning cannot be turned off), or an effort setting on a model with no documented effort levels. | [Reasoning](https://docs.grok.com/developers/model-capabilities/text/reasoning) |
| CG023 | FAIL | `reasoning=…` passed to `chat.completions.create()` in Python. The OpenAI Python SDK raises `TypeError` before anything is sent (checked with openai 3.69.0). Use `reasoning_effort=`, `extra_body=`, or `responses.create(…, reasoning=…)`. | [Reasoning](https://docs.grok.com/developers/model-capabilities/text/reasoning) |
| CG024 | INFO | `presence_penalty`, `frequency_penalty` or `stop` on the Responses API: accepted, but ignored. | [Reasoning](https://docs.grok.com/developers/model-capabilities/text/reasoning) |
| CG030 | WARN | Server-side tools without a confirmed positive `max_turns` or `maxTurns` limit. SDK calls are checked for integer literals in request options. Comments, prompts and nested tool definitions do not set the limit. For a variable or expression, check the runtime value. Raw HTTP uses an approximate window around the endpoint. One turn may include multiple billable calls. [Estimate these costs](../README.md#estimate-token-and-tool-costs-offline) separately. | [Tool usage details](https://docs.grok.com/developers/tools/tool-usage-details) |
| CG040 | INFO | A Chat Completions call. xAI marks Chat Completions deprecated (it still works); new features come to the Responses API first. | [Chat Completions](https://docs.grok.com/developers/model-capabilities/legacy/chat-completions), [Migration guide](https://docs.grok.com/developers/model-capabilities/text/comparison) |
| CG050 | FAIL | A real-looking xAI API key (`xai-` plus 40 or more letters and digits) written in a file. Always masked in output. Placeholders such as `xai-your-key` are ignored. | [Quickstart](https://docs.grok.com/developers/quickstart) |
| CG060 | WARN | Only with `--live`: a model ID in your code that is not in the `GET /v1/models` list (IDs and aliases) for your key today. | [List models](https://docs.grok.com/developers/rest-api-reference/inference/models) |

## What call-gauge skips

- `node_modules`, `.git`, `dist`, `build`, virtual environments and other generated folders; lock files; files over 1 MB.
- Real `.env` files are never opened (`.env.example`, `.env.sample`, `.env.template` are read).
- Test files and folders (`test/`, `tests/`, `fixtures/`, `*.test.ts`, `test_*.py`, …), because tests often use old IDs on purpose. Add `--include-tests` to read them.
- Lines that are only a comment, for model IDs.
- Markdown and text files, unless you add `--include-docs`.
