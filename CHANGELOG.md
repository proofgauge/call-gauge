# Changelog

## Unreleased

- Added an offline cost estimator with per-workload, token and tool breakdowns, exact USD budget comparisons and Markdown and JSON reports.
- Fixed CG030 cases where mentions of `max_turns` in comments, prompts or unrelated requests hid tool cost warnings. A dynamic limit now prompts a runtime check.

## 0.1.0 (2026-12-15)

- First release: 11 offline rules (CG001-CG050) for Grok / xAI API calls in Python, JavaScript/TypeScript, notebooks, shell/curl and config files, plus the opt-in `--live` model check (CG060).
- Text, JSON, Markdown and SARIF reports; GitHub Actions annotations; composite GitHub Action; guided mode (`npm start`).
- Rules dated 2026-12-15, each linked to its source.
