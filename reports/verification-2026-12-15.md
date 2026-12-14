# Verification, 2026-12-15

What was actually run for call-gauge 0.1.0, and what was not.

## Automated tests

30 tests (17 rule and scanner tests, 13 command-line, npm-bin, guided-mode, live-check and README tests), run with Node.js on Linux before release, and in [CI](https://github.com/proofgauge/call-gauge/actions).

**CI status on the latest commit (2026-12-15):** Ubuntu and Windows pass with Node.js 20, 22 and 24, and the job that runs this repository as a GitHub Action passes (on the demo project and on a clean project). **macOS is not confirmed on the latest commit.** GitHub's status page reported "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times", and the macOS jobs stayed queued for about 15 minutes and were then cancelled without running ("The job was not acquired by Runner of type hosted even after multiple attempts"). Earlier runs did get macOS runners twice: macOS with Node.js 22 (commit 7e1c1b4) and macOS 15 with Node.js 20 (commit 39d325b), both passed. To ask for fewer macOS runners, the macOS job now runs Node.js 20, 22 and 24 one after another in a single job. Re-check the [CI runs](https://github.com/proofgauge/call-gauge/actions) later.

## One fact checked by hand

CG023 says the OpenAI Python SDK rejects `reasoning=` on `chat.completions.create()` before sending anything. Checked with `openai` 3.69.0 and a client pointed at an unreachable local address: the call raised `TypeError: Completions.create() got an unexpected keyword argument 'reasoning'`. No request was sent.

## Runs on three public xAI projects

Shallow clones, default options (test files skipped, docs not read). Each finding was read by hand.

| Project (commit) | Files read | Findings | Reading by hand |
|---|---|---|---|
| [xai-org/xai-sdk-python](https://github.com/xai-org/xai-sdk-python) (884ba42, 2026-10-30) | 174 | 2 FAIL, 20 WARN | `src/xai_sdk/types/model.py` still lists retired IDs (`grok-3`, `grok-4-0709`, `grok-4-fast-*`, `grok-4-1-fast-*`, `grok-code-fast-1`, `grok-imagine-image-quality`) and `grok-build-0.1`: the same list as the open issue [#263](https://github.com/xai-org/xai-sdk-python/issues/263), found independently. `search.py` still passes `search_parameters`. 12 example calls use server-side tools without `max_turns`. These are type hints, a compatibility path and examples, not necessarily bugs; the findings are correct for what the rules check. |
| [xai-org/xai-cookbook](https://github.com/xai-org/xai-cookbook) (251399f, 2026-12-11) | 307 (incl. notebooks) | 1 WARN | One notebook cell calls `x_search` without `max_turns`. Everything else uses current IDs. |
| [superagent-ai/grok-cli](https://github.com/superagent-ai/grok-cli) (fb97af8, 2026-05-15) | 109 (48 test files skipped) | 7 WARN | `src/grok/models.ts` lists retired IDs as models and aliases. The last commit is from the day of the May 15 retirement. |

No finding was judged a false alarm in these 30 items. This says nothing about missed problems (false negatives): call-gauge reads text and can miss requests built across files or from variables.

## Not verified

- `--live` was tested only against a mocked `/v1/models` response; we have not run it with a real xAI API key.
- The HTTP status codes (400, 410) come from the xAI docs and the linked public reports; we did not send requests to the xAI API.
- No outside users yet.
