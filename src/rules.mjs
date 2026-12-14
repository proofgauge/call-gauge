// call-gauge rule data. Every entry cites the page it came from.
// Rules are a snapshot: RULES_DATE is the day the sources were read.

export const RULES_DATE = '2026-12-15';

export const SOURCES = {
  retire: 'https://docs.grok.com/developers/migration/may-15-retirement',
  notes: 'https://docs.grok.com/developers/release-notes',
  reasoning: 'https://docs.grok.com/developers/model-capabilities/text/reasoning',
  chat: 'https://docs.grok.com/developers/model-capabilities/legacy/chat-completions',
  migrate: 'https://docs.grok.com/developers/model-capabilities/text/comparison',
  turns: 'https://docs.grok.com/developers/tools/tool-usage-details',
  tools: 'https://docs.grok.com/developers/tools/overview',
  livesearch: 'https://github.com/vercel/ai/commit/23f9d72fb0ae60f0bb9d635b6857174f94cbed5d',
  models: 'https://docs.grok.com/developers/rest-api-reference/inference/models',
  keys: 'https://docs.grok.com/developers/quickstart',
};

/** Retired or deprecated model IDs. kind: 'redirect' still answers but is served by another model; 'eol' is no longer served. */
export const MODEL_STATUS = {
  'grok-4-1-fast-reasoning': { kind: 'redirect', since: '2026-05-15', to: 'grok-4.3 (low reasoning effort)', billing: 'billed at grok-4.3 prices ($1.25 / $2.50 per 1M input / output tokens)', src: 'retire' },
  'grok-4-1-fast-non-reasoning': { kind: 'redirect', since: '2026-05-15', to: 'grok-4.3 (reasoning effort none)', billing: 'billed at grok-4.3 prices ($1.25 / $2.50 per 1M input / output tokens)', src: 'retire' },
  'grok-4-fast-reasoning': { kind: 'redirect', since: '2026-05-15', to: 'grok-4.3 (low reasoning effort)', billing: 'billed at grok-4.3 prices ($1.25 / $2.50 per 1M input / output tokens)', src: 'retire' },
  'grok-4-fast-non-reasoning': { kind: 'redirect', since: '2026-05-15', to: 'grok-4.3 (reasoning effort none)', billing: 'billed at grok-4.3 prices ($1.25 / $2.50 per 1M input / output tokens)', src: 'retire' },
  'grok-4-0709': { kind: 'redirect', since: '2026-05-15', to: 'grok-4.3 (low reasoning effort)', billing: 'billed at grok-4.3 prices ($1.25 / $2.50 per 1M input / output tokens)', src: 'retire' },
  'grok-3': { kind: 'redirect', since: '2026-05-15', to: 'grok-4.3 (reasoning effort none)', billing: 'billed at grok-4.3 prices ($1.25 / $2.50 per 1M input / output tokens)', src: 'retire' },
  'grok-code-fast-1': { kind: 'redirect', since: '2026-05-15', to: 'grok-build-0.1, which itself reached end of life on 2026-11-19', billing: '', src: 'retire', uncertain: true },
  'grok-build-0.1': { kind: 'eol', since: '2026-11-19', to: 'nothing (no longer served on the API)', billing: '', src: 'notes' },
  'grok-imagine-image-pro': { kind: 'redirect', since: '2026-05-15', to: 'grok-imagine-image-2.0 with quality "low" (via grok-imagine-image-quality)', billing: 'billed at the grok-imagine-image-2.0 low-quality price', src: 'notes' },
  'grok-imagine-image-quality': { kind: 'redirect', since: '2026-11-02', to: 'grok-imagine-image-2.0 with quality "low"', billing: 'billed at the grok-imagine-image-2.0 low-quality price', src: 'notes' },
  'grok-voice-2.0': { kind: 'redirect', since: '2026-10-14', to: 'deprecated; set grok-voice-3.0 or grok-voice-latest (same price)', billing: '', src: 'notes' },
  'grok-voice-transcribe-1.0': { kind: 'redirect', since: '2026-10-02', to: 'grok-voice-transcribe-2.0 (same price)', billing: '', src: 'notes' },
};

/** Documented reasoning-effort values (reasoning page, effort table). always: reasoning cannot be turned off. */
export const REASONING = {
  'grok-4.7': { always: true, efforts: ['low', 'medium', 'high', 'xhigh'] },
  'grok-4.6': { always: true, efforts: ['low', 'medium', 'high', 'xhigh'] },
  'grok-4.5': { always: true, efforts: ['low', 'medium', 'high'] },
  'grok-4.3': { always: false, efforts: ['none', 'low', 'medium', 'high'] }, // reasoning page lists none/low/medium; the May 15 notice also lists high
  'grok-4.20-multi-agent': { always: true, efforts: ['low', 'medium', 'high', 'xhigh'] },
  'grok-4.20-0309-reasoning': { always: true, efforts: null },
  'grok-4.20-0309-non-reasoning': { always: false, never: true, efforts: null },
};

/** Server-side tools that run in xAI's agent loop and are billed per call (tools overview). */
export const SERVER_TOOLS = ['web_search', 'x_search', 'code_execution', 'code_interpreter', 'collections_search', 'mcp'];

/** Human text for each rule. */
export const RULES = {
  CG001: { sev: 'FAIL', title: 'Model is no longer served', src: 'notes' },
  CG002: { sev: 'WARN', title: 'Retired model: your request is answered by a different model', src: 'retire' },
  CG010: { sev: 'FAIL', title: 'Live Search (search_parameters) was removed', src: 'livesearch' },
  CG020: { sev: 'FAIL', title: 'presence_penalty / frequency_penalty is rejected (HTTP 400)', src: 'reasoning' },
  CG021: { sev: 'FAIL', title: '"stop" is rejected by reasoning models (HTTP 400)', src: 'reasoning' },
  CG022: { sev: 'WARN', title: 'Reasoning effort value is not documented for this model', src: 'reasoning' },
  CG023: { sev: 'FAIL', title: 'reasoning= is not a chat.completions.create() argument in the OpenAI Python SDK', src: 'reasoning' },
  CG024: { sev: 'INFO', title: 'Parameter is accepted but ignored on the Responses API', src: 'reasoning' },
  CG030: { sev: 'WARN', title: 'Server-side tools without max_turns: no cap on the agent loop', src: 'turns' },
  CG040: { sev: 'INFO', title: 'Chat Completions is deprecated; new features land on the Responses API', src: 'chat' },
  CG050: { sev: 'FAIL', title: 'An xAI API key is written in the code', src: 'keys' },
  CG060: { sev: 'WARN', title: 'Model is not listed for your API key (live check)', src: 'models' },
};
