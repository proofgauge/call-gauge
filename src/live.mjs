// Optional live check (--live). The ONLY file in call-gauge that uses the network.
// It sends one GET https://api.x.ai/v1/models with your own XAI_API_KEY (listing models does not generate tokens)
// and compares the model IDs found in your code with the IDs and aliases your key can use today.
// The key is read from the environment, sent only to api.x.ai, and never printed or saved.
import { RULES, SOURCES } from './rules.mjs';

export const MODELS_URL = 'https://api.x.ai/v1/models';

export async function fetchModelIds(apiKey, fetchImpl = globalThis.fetch, timeoutMs = 15000) {
  if (!apiKey) throw new Error('No API key: set XAI_API_KEY in your environment (call-gauge never asks for it on the command line).');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(MODELS_URL, { headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' }, signal: ctrl.signal });
    if (!r.ok) throw new Error('api.x.ai answered HTTP ' + r.status + (r.status === 401 || r.status === 403 ? ' (check that XAI_API_KEY is valid)' : ''));
    const j = await r.json();
    const ids = new Set();
    for (const m of (j && Array.isArray(j.data) ? j.data : [])) {
      if (m && typeof m.id === 'string') ids.add(m.id);
      for (const a of (m && Array.isArray(m.aliases) ? m.aliases : [])) if (typeof a === 'string') ids.add(a);
    }
    if (!ids.size) throw new Error('api.x.ai returned no models');
    return ids;
  } finally { clearTimeout(t); }
}

/** Adds CG060 findings for code model IDs the key cannot see. Returns the number added. */
export function applyLive(res, ids) {
  let added = 0;
  for (const m of res.models) {
    if (ids.has(m.id)) continue;
    if (res.findings.some((f) => f.model === m.id && (f.rule === 'CG001' || f.rule === 'CG002'))) continue;
    res.findings.push({ rule: 'CG060', severity: 'WARN', title: RULES.CG060.title, file: m.file, line: m.line, snippet: '', model: m.id, detail: m.id + ' is not in the model list api.x.ai returned for your key today. It may be retired, renamed, region- or team-limited, or a typo.', fix: 'Compare with the list from GET /v1/models and switch to a listed ID.', source: SOURCES.models });
    res.counts.WARN++;
    added++;
  }
  const ORDER = { FAIL: 0, WARN: 1, INFO: 2 };
  res.findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
  return added;
}
