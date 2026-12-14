import { RULES_DATE, RULES } from './rules.mjs';
import { DISCLAIMER, VERSION } from './disclaimer.mjs';
import { mask } from './mask.mjs';

export const where = (f) => f.file + (f.cell ? ' (cell ' + f.cell + ')' : '') + ':' + f.line;
const ICON = { FAIL: 'FAIL', WARN: 'WARN', INFO: 'INFO' };
const HEAD = { FAIL: 'Will break or is unsafe', WARN: 'Works, but not the way the code says (model, price or cost risk)', INFO: 'Worth knowing' };

export function verdict(res) {
  if (res.counts.FAIL) return 'FAIL';
  if (res.counts.WARN) return 'WARN';
  return 'PASS';
}

export function summaryLine(res) {
  const v = verdict(res);
  const words = { PASS: 'No problems found in the xAI calls call-gauge could read.', WARN: 'Nothing will obviously break, but some calls do not do what they say.', FAIL: 'Some calls will fail, or a key is exposed. Fix the FAIL items first.' };
  return v + ' - ' + words[v];
}

export function renderText(res, opts = {}) {
  const out = [];
  out.push('call-gauge ' + VERSION + ' - checks your Grok / xAI API calls (rules as of ' + RULES_DATE + ')');
  out.push('Folder: ' + (opts.displayRoot || res.root));
  out.push('Files read: ' + res.filesRead + '  |  files that use xAI: ' + res.xaiFiles + '  |  FAIL ' + res.counts.FAIL + '  WARN ' + res.counts.WARN + '  INFO ' + res.counts.INFO);
  if (res.testFilesSkipped) out.push('Test files and folders skipped: ' + res.testFilesSkipped + ' (add --include-tests to read them)');
  out.push('');
  out.push(summaryLine(res));
  if (res.xaiFiles === 0 && res.findings.length === 0) out.push('(No file here mentions api.x.ai, XAI_API_KEY, the xAI SDK or a grok- model, so there was nothing to check.)');
  for (const sev of ['FAIL', 'WARN', 'INFO']) {
    const list = res.findings.filter((f) => f.severity === sev);
    if (!list.length || (sev === 'INFO' && opts.quiet)) continue;
    out.push('');
    out.push('== ' + ICON[sev] + ' (' + list.length + '): ' + HEAD[sev] + ' ==');
    const groups = new Map();
    for (const f of list) { const k = f.rule + '|' + f.detail + '|' + f.fix; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
    for (const g of groups.values()) {
      const f = g[0];
      out.push('');
      out.push('[' + f.rule + '] ' + where(f) + '  ' + f.title);
      if (f.snippet) out.push('    > ' + f.snippet);
      if (g.length > 1) out.push('    Also at: ' + g.slice(1).map(where).join(', '));
      out.push('    Why: ' + f.detail);
      out.push('    Fix: ' + f.fix);
      if (!opts.quiet) out.push('    Source: ' + f.source);
    }
  }
  if (opts.quiet && res.counts.INFO) out.push('', '(' + res.counts.INFO + ' INFO item(s) hidden by --quiet.)');
  out.push('');
  out.push('Next: fix FAIL first, then WARN. Rules are a snapshot from ' + RULES_DATE + '; add --live with your own XAI_API_KEY to compare the model IDs in your code with what your key can use today.');
  out.push('');
  out.push(DISCLAIMER);
  return out.join('\n') + '\n';
}

export function renderJson(res, extra = {}) {
  return JSON.stringify({ schemaVersion: 1, tool: 'call-gauge', version: VERSION, rulesDate: RULES_DATE, verdict: verdict(res), ...res, root: undefined, ...extra, disclaimer: DISCLAIMER }, null, 2) + '\n';
}

const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
export function renderMarkdown(res) {
  const out = ['# call-gauge report', '', '**' + summaryLine(res) + '**', '', 'Rules as of ' + RULES_DATE + ' · files read ' + res.filesRead + ' · files that use xAI ' + res.xaiFiles + ' · FAIL ' + res.counts.FAIL + ' · WARN ' + res.counts.WARN + ' · INFO ' + res.counts.INFO, ''];
  if (res.findings.length) {
    out.push('| Level | Rule | Where | What | Fix |', '|---|---|---|---|---|');
    for (const f of res.findings) out.push('| ' + f.severity + ' | [' + f.rule + '](' + f.source + ') | ' + esc(where(f)) + ' | ' + esc(f.detail) + ' | ' + esc(f.fix) + ' |');
  } else out.push('No findings.');
  out.push('', '## Disclaimer', '', DISCLAIMER, '');
  return out.join('\n');
}

export function renderSarif(res) {
  const used = [...new Set(res.findings.map((f) => f.rule))];
  const level = { FAIL: 'error', WARN: 'warning', INFO: 'note' };
  return JSON.stringify({
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'call-gauge', version: VERSION, informationUri: 'https://github.com/proofgauge/call-gauge', rules: used.map((id) => ({ id, name: id, shortDescription: { text: RULES[id].title }, helpUri: res.findings.find((f) => f.rule === id).source, defaultConfiguration: { level: level[RULES[id].sev] } })) } },
      results: res.findings.map((f) => ({ ruleId: f.rule, level: level[f.severity], message: { text: f.detail + ' Fix: ' + f.fix }, locations: [{ physicalLocation: { artifactLocation: { uri: f.file }, region: { startLine: f.line } } }] })),
    }],
  }, null, 2) + '\n';
}

/** GitHub Actions workflow commands, one per finding. */
export function renderAnnotations(res, prefix = '') {
  const kind = { FAIL: 'error', WARN: 'warning', INFO: 'notice' };
  const enc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  const encP = (s) => enc(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
  return res.findings.map((f) => '::' + kind[f.severity] + ' file=' + encP(prefix + f.file) + ',line=' + f.line + ',title=' + encP('call-gauge ' + f.rule + ': ' + f.title) + '::' + enc(mask(f.detail + ' Fix: ' + f.fix))).join('\n') + (res.findings.length ? '\n' : '');
}
