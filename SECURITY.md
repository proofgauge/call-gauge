# Security

call-gauge only reads files. It makes no network requests unless you pass `--live`, and then it sends one `GET https://api.x.ai/v1/models` with the key from your `XAI_API_KEY` environment variable and nothing else (a CI check enforces that `src/live.mjs` is the only file with network code). Keys it finds in your code are always masked in its output.

If you find a security problem, please open a GitHub issue **without** including any secret, or contact [@proofgauge](https://x.com/proofgauge) on X.
