# call-gauge

[![ci](https://github.com/proofgauge/call-gauge/actions/workflows/ci.yml/badge.svg)](https://github.com/proofgauge/call-gauge/actions/workflows/ci.yml)

**Will your Grok API code still work, and what will it cost?** call-gauge reads your project and finds the xAI API calls that quietly changed under you: retired Grok model names that are now answered by a different model at a different price, the removed Live Search, parameters Grok rejects with an error, server-side search tools with no cap on the agent loop, and xAI API keys written into code. Every finding says why, how to fix it, and links to the xAI page it is based on.

Works offline. No API key needed, no dependencies. Optional `--live` check with your own key. MIT license.

日本語: [README.ja.md](README.ja.md)

**Planning a budget?** [Estimate token and tool costs offline](#estimate-token-and-tool-costs-offline) with your own volumes and prices.

```text
== FAIL (6): Will break or is unsafe ==

[CG010] support_bot.py:34  Live Search (search_parameters) was removed
    > extra_body={"search_parameters": {"mode": "auto"}},
    Why: This request sets search_parameters (Live Search). xAI removed Live Search: requests that still send it fail (410 Gone, ...).
    Fix: Delete search_parameters and add the server-side tools instead: tools=[{"type":"web_search"}] ... with max_turns set.

== WARN (6): Works, but not the way the code says (model, price or cost risk) ==

[CG002] support_bot.py:9  Retired model: your request is answered by a different model
    > model="grok-3",
    Why: grok-3 (retired 2026-05-15) is now answered by grok-4.3 (reasoning effort none), billed at grok-4.3 prices ...
```

*Part of the output of `npm run demo`, which checks a small made-up sample project.*

## Who it is for

- **You wrote a Grok app some months ago** (a bot, a script, a site feature) and want to know whether it still does what you think, without reading every xAI changelog.
- **You maintain a library or app with an xAI provider** and want a CI check that flags parameters Grok rejects before users report a 400.
- **You use web search or X search through the API** and want to make sure no request can run an uncapped search loop.

## Why this exists

These are real, recent problems developers hit with the xAI API:

- Retired model IDs keep working but are **redirected and billed as another model**. The xAI Python SDK's own type hints still offered several of them as of 2026-12-11 ([xai-sdk-python#263](https://github.com/xai-org/xai-sdk-python/issues/263)).
- Apps sent parameters Grok reasoning models reject and got **HTTP 400** in production ([lobehub#14175](https://github.com/lobehub/lobehub/issues/14175), [smolagents#1766](https://github.com/huggingface/smolagents/pull/1766)), or passed `reasoning=` to the OpenAI Python SDK and **failed before the request left the process** ([gatewayz-backend#2335](https://github.com/Alpaca-Network/gatewayz-backend/issues/2335)).
- **Live Search was removed**; requests that still send `search_parameters` fail with 410 ([Vercel AI SDK change](https://github.com/vercel/ai/commit/23f9d72fb0ae60f0bb9d635b6857174f94cbed5d)).
- Server-side **web search can run many searches in one request**; a Reddit post in r/grok reported runaway search loops costing tens of dollars per request ([r/grok](https://www.reddit.com/r/grok/comments/1wqnzo4/psa_grok_47_web_search_over_the_api_can_loop_for/)). `max_turns` is the documented guard.

Other free tools check retired model IDs across many providers (for example [model-graveyard](https://github.com/esbuilds/model-graveyard)). call-gauge focuses on xAI and also checks **how each call is built**: which parameters it sends to which Grok model, whether Live Search is still used, and whether server-side tools have `max_turns`.

## Choose your track

| | **Beginner** | **Pro / CI** |
|---|---|---|
| For | You have a project that calls Grok and do not use the command line much. | Developers, CI pipelines, pre-commit hooks. |
| How | `npm start` opens a guided mode: try the demo, or check a folder, and save a report. | `npx --yes github:proofgauge/call-gauge .`, the GitHub Action, JSON / SARIF output, exit codes. |

## Beginner: start in 3 steps

You need **Node.js** 20 or newer. Node.js is a free program that runs JavaScript tools on your computer; get the "LTS" version from [nodejs.org](https://nodejs.org/).

1. **Download** this project: the green **Code** button above → **Download ZIP**, then unzip it.
2. **Open a terminal in the unzipped folder** (a terminal is the text window where you type commands). Windows: open the folder, click the address bar, type `cmd`, press Enter. Mac: right-click the folder → **New Terminal at Folder**.
3. **Type `npm start`** and press Enter. Choose **1** to see the demo, or **2** and drag your own project folder into the window.

call-gauge only reads your files. Nothing is changed and nothing is sent anywhere.

**Reading the result:**

| Level | Meaning |
|---|---|
| **FAIL** | The call will not work as written (an error such as HTTP 400 or 410), or an API key is written in the code. Fix these first. |
| **WARN** | The call works, but not the way the code says: a retired model name is answered by another model at another price, or search tools can loop without a cap. |
| **INFO** | Worth knowing, nothing is broken (for example: Chat Completions is deprecated, a setting is ignored). |
| **PASS** | Nothing found. Not a guarantee: call-gauge reads text and can miss things. |

## Estimate token and tool costs offline

From the project directory with Node.js 20 or later, try the sample or supply a local JSON plan. This mode reads only the plan. It does not scan the project, contact a service or infer prices from a model name.

```sh
node src/cli.mjs --estimate-demo
node src/cli.mjs --estimate fixtures/cost/example.json --budget-usd 13.65 --json -
node src/cli.mjs --estimate fixtures/cost/example.json --md costs.md
```

The [sample plan](fixtures/cost/example.json) uses made-up prices. Its 1,000 lookups cost $12.45, including $10 for 2,000 tool calls. Another 200 summaries cost $1.20. The **total is $13.65**. Set the budget to `13.64` to see a one-cent overrun. A budget check only compares the estimate. It cannot limit actual spending.

Copy the plan and replace the sample values. Keep it under 1 MB. Give each workload a unique, non-sensitive name. Supply `requests` for the entire period and the following values **per request**, including any repeated model calls.

| Field | How to count it |
|---|---|
| `inputTokens` | All input tokens, including cached input. |
| `cachedInputTokens` | The cached portion of input, zero by default. |
| `outputTokens` | Total billable output tokens. |
| `usdPerMillion` | Prices per million tokens for `input` (uncached), `output` and `cached` when used. |
| `tools` | Optional array of tools. Each needs a unique `name`, `calls` per request and `usdPerCall`. Count every billable call, including parallel calls in one turn. |

Use integer counts between 0 and 9,007,199,254,740,991, with at least one request. Quote USD prices as decimal strings with up to six decimal places. Include every charge you want counted. Split different prices or workloads into separate rows. Each subtotal equals requests multiplied by the cost of uncached input, cached input, output and tool calls for one request.

`--budget-usd` accepts up to 12 decimal places. Exit code `0` includes equality, `1` means over budget and `3` indicates an invalid plan, option or output path. Estimate reports require new output files. With `--json -`, stdout contains only JSON and stderr gets the summary. Counts and USD amounts in the report are decimal strings so large totals and fractional cents survive export.

For library use, import `estimateCost` from `call-gauge` and call `estimateCost(plan, { budgetUsd: '13.65' })`. Run `npm test` for synthetic regression tests.

## Pro / CI

```sh
npx --yes github:proofgauge/call-gauge .                 # check the current folder
npx --yes github:proofgauge/call-gauge . --fail-on warn  # exit 1 on WARN too
npx --yes github:proofgauge/call-gauge . --json - | jq '.findings[] | .rule'
XAI_API_KEY=... npx --yes github:proofgauge/call-gauge . --live   # also compare model IDs with what your key can use today
```

**GitHub Action** (findings appear as annotations on the pull request):

```yaml
- uses: actions/checkout@v4
- uses: proofgauge/call-gauge@v0.1.0
  with:
    path: .            # folder to check
    fail-on: fail      # fail, warn, info or none
    sarif: call-gauge.sarif   # optional: upload with github/codeql-action/upload-sarif
```

| Option | What it does |
|---|---|
| `[folder]` | Folder (or one file) to check. Default: the current folder. |
| `--fail-on fail\|warn\|info\|none` | Exit 1 when a finding at this level or worse exists (default `fail`). |
| `--json [file\|-]`, `--md [file]`, `--sarif [file]` | Save reports. `--json -` prints JSON on stdout and the text on stderr. |
| `--annotations`, `--no-annotations` | Print GitHub Actions annotations, or never print them (default: automatic when `GITHUB_ACTIONS=true`, except with `--json -`). The Action has an `annotations: true\|false` input. |
| `--include-tests`, `--include-docs` | Also read test files (skipped by default, they often use old IDs on purpose) and `.md` / `.rst` / `.txt` files. |
| `--live` | Send one `GET https://api.x.ai/v1/models` with your `XAI_API_KEY` (listing models does not generate tokens) and flag model IDs your key cannot see (CG060). |
| `--quiet`, `--list-rules`, `--explain CG030`, `-i` | Shorter output, all rules, one rule, guided mode. |

**Exit codes:** `0` OK · `1` findings at or above `--fail-on` · `2` `--live` failed (the offline report is still printed) · `3` usage error.

**As a library:** `import { scan, renderText } from 'call-gauge'`. The JSON report has `schemaVersion: 1`.

## Saving reports safely

Use separate paths for each format. A scan can refresh a previous report with
the matching call-gauge header. Choose another file for an unrelated document,
an explicit input or a symbolic link. Cost estimates always require new files.
A folder scan omits a previous report at a selected output path.

Reports are prepared together and a failed update triggers rollback. Keep
enough space for both versions, use one writer per path and check any
`.call-gauge-` directories if recovery fails. With `--json -` stdout contains
only JSON, even with `--annotations`.

## What it checks

12 rules, each with its source: **[docs/rules.md](docs/rules.md)**. In short:

| Rule | Level | Finds |
|---|---|---|
| CG001 | FAIL | Model no longer served (`grok-build-0.1`) |
| CG002 | WARN | Retired model answered by another model at another price (`grok-3`, `grok-4-0709`, `grok-4-fast-*`, `grok-4-1-fast-*`, `grok-code-fast-1`, old image and voice IDs) |
| CG010 | FAIL | Live Search (`search_parameters`), removed |
| CG020 / CG021 | FAIL | `presence_penalty`, `frequency_penalty`, or `stop` with a reasoning model, on Chat Completions (HTTP 400) |
| CG022 | WARN | Reasoning effort value not documented for that model |
| CG023 | FAIL | `reasoning=` passed to `chat.completions.create()` in Python (TypeError) |
| CG024 | INFO | Parameters the Responses API accepts but ignores |
| CG030 | WARN | A positive turn limit could not be confirmed for server-side tools. Check the runtime value when using a variable. |
| CG040 | INFO | Chat Completions (deprecated; Responses API recommended) |
| CG050 | FAIL | xAI API key written in a file (always masked) |
| CG060 | WARN | `--live` only: model ID not listed for your key today |

Reads Python, JavaScript / TypeScript, Jupyter notebooks, shell / curl, JSON, YAML, TOML and `.env.example` files. It understands the OpenAI SDK pointed at `api.x.ai`, the xAI SDK, the Vercel AI SDK (`@ai-sdk/xai`) and raw HTTP. It never opens real `.env` files.

## How this was built (Grok Bot scope)

The original version of call-gauge was built with **Grok Bot**, xAI's AI assistant, working in its own Linux workspace. The cost estimator and the additional turn-limit tests were developed later with synthetic examples.

- **Done by Grok Bot:** the research (xAI docs and the public issues linked above, read on 2026-12-15), the rules and their sources, the code in `src/`, the automated tests, the demo project, the GitHub Action, the CI (Ubuntu, Windows and macOS), and these READMEs.
- **Done by the project owner, outside Grok Bot:** asking for a tool for Grok developers, and approving publication.
- **Checked for real:** the automated tests; the `reasoning=` TypeError with the OpenAI Python SDK 3.69.0 (no request sent); and runs on three public xAI projects, described in [reports/verification-2026-12-15.md](reports/verification-2026-12-15.md).
- **Not checked yet:** `--live` has only been tested against a mocked API response, because we have not run it with a real xAI key. No outside users so far.

**CI status (2026-12-15):** the 30 tests pass in CI on **Ubuntu and Windows with Node.js 20, 22 and 24**, and the GitHub Action job passes. The **macOS job has not been confirmed yet**: GitHub reported that macOS runner capacity was constrained, and the macOS jobs stayed queued until GitHub cancelled them without running ("The job was not acquired by Runner of type hosted"). Two earlier macOS jobs did run and pass (macOS with Node.js 22, and macOS 15 with Node.js 20). The 30 tests also pass locally on Linux. See the [CI runs](https://github.com/proofgauge/call-gauge/actions).

## Privacy

- call-gauge only reads files. Without `--live` it makes no network requests; a CI check makes sure `src/live.mjs` is the only file with network code and that it only talks to `api.x.ai`.
- With `--live`, your key is read from the `XAI_API_KEY` environment variable, sent only to `https://api.x.ai/v1/models`, and never printed or saved.
- Keys and tokens it finds (xAI, OpenAI, GitHub, AWS, Google, Slack, JWTs, Bearer headers) are masked in every report.

## Disclaimer

call-gauge is provided as is, without warranty. Nothing it reports is absolute: the xAI API, its models, prices and rules change, and the rules call-gauge relies on (dated in each report) can change or be wrong. It reads text and can miss problems or flag code that is fine. The author accepts no liability for leaked API keys, for any damage, cost or data loss, or for any claims resulting from them, arising from use of this tool.

## License

[MIT](LICENSE)
