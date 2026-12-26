// call-gauge scanner: finds xAI / Grok API calls in source files and checks them against the rules.
// Read-only and offline. Heuristic: it reads text, it does not run or fully parse your code.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { MODEL_STATUS, REASONING, SERVER_TOOLS, RULES, SOURCES } from './rules.mjs';
import { mask, XAI_KEY, looksLikeRealXaiKey } from './mask.mjs';

const CODE_EXT = new Set(['.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.mts', '.cts', '.go', '.rb', '.java', '.kt', '.cs', '.php', '.rs', '.swift', '.dart', '.ex', '.exs', '.sh', '.bash', '.zsh', '.ps1', '.json', '.jsonc', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.ipynb', '.vue', '.svelte', '.astro']);
const DOC_EXT = new Set(['.md', '.mdx', '.rst', '.txt']);
const ENV_EXAMPLES = /^\.env\.(example|sample|template|dist)$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'coverage', 'target', 'vendor', '.venv', 'venv', 'env', '__pycache__', '.next', '.nuxt', '.cache', '.tox', '.mypy_cache', '.pytest_cache', 'site-packages', '.idea', '.vscode', 'call-gauge-report']);
const SKIP_FILES = /^(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Pipfile\.lock|Cargo\.lock|composer\.lock|go\.sum|bun\.lockb)$/;
const MAX_BYTES = 1_000_000;
const TEST_DIRS = new Set(['test', 'tests', '__tests__', 'spec', 'specs', 'testdata', 'fixtures', '__mocks__', 'e2e']);
const TEST_FILE = /(^test_.*\.py$|_test\.(py|go|rb)$|\.(test|spec)\.[cm]?[jt]sx?$|^conftest\.py$)/i;

const XAI_MARKER = /api\.x\.ai|XAI_API_KEY|xai_sdk|xai-sdk|@ai-sdk\/xai|langchain[_-]xai|ChatXAI|createXai|\bxai\s*\(|provider\s*[:=]\s*['"]xai['"]|['"]grok-\d/i;
const SLUG_RE = /(?<![\w.\-])(grok-[a-z0-9](?:[\w.\-]*\w)?)(?![\w\-])/gi;
const COMMENT_LINE = /^\s*(#|\/\/|\/\*|\*|<!--|--\s|;|rem\s)/i;

/** List files to scan under root. */
export function listFiles(root, opts = {}, skipped = { tests: 0 }) {
  const out = [];
  const st = statSync(root);
  if (st.isFile()) return [root];
  const walk = (dir, depth) => {
    if (depth > 25) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || (opts.skipDirs || []).includes(e.name)) continue;
        if (!opts.includeTests && TEST_DIRS.has(e.name.toLowerCase())) { skipped.tests++; continue; }
        walk(full, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      if (SKIP_FILES.test(e.name)) continue;
      if (/^\.env/i.test(e.name) && !ENV_EXAMPLES.test(e.name)) continue; // never open real .env files
      const ext = path.extname(e.name).toLowerCase();
      if (!opts.includeTests && TEST_FILE.test(e.name)) { skipped.tests++; continue; }
      if (CODE_EXT.has(ext) || ENV_EXAMPLES.test(e.name) || (opts.includeDocs && DOC_EXT.has(ext))) out.push(full);
    }
  };
  walk(root, 0);
  return out;
}

/** Index of the parenthesis that closes the one at openIdx, skipping strings and comments. */
export function matchParen(text, openIdx, limit = 12000) {
  let depth = 0;
  const end = Math.min(text.length, openIdx + limit);
  for (let i = openIdx; i < end; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '\u0060') {
      const triple = text.startsWith(c.repeat(3), i);
      const q = triple ? c.repeat(3) : c;
      let j = i + q.length;
      while (j < end) {
        if (text[j] === '\\') { j += 2; continue; }
        if (text.startsWith(q, j)) break;
        if (!triple && c !== '\u0060' && text[j] === '\n') break;
        j++;
      }
      i = j + q.length - 1;
      continue;
    }
    if (c === '#' && (i === 0 || /[\s]/.test(text[i - 1]))) { const nl = text.indexOf('\n', i); if (nl < 0) return -1; i = nl; continue; }
    if (c === '/' && text[i + 1] === '/') { const nl = text.indexOf('\n', i); if (nl < 0) return -1; i = nl; continue; }
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

const lineOf = (starts, idx) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; } return lo + 1; };

const CALLS = [
  { re: /\bchat\.completions\.(?:create|stream|parse)\s*\(/g, api: 'chat', sdk: 'openai' },
  { re: /\bresponses\.(?:create|stream|parse)\s*\(/g, api: 'responses', sdk: 'openai' },
  { re: /\bchat\.create\s*\(/g, api: 'xai_sdk', sdk: 'xai_sdk' },
  { re: /\b(?:generateText|streamText|generateObject|streamObject)\s*\(/g, api: 'aisdk', sdk: 'aisdk' },
];
const URL_CALLS = [
  { re: /\/v1\/chat\/completions\b/g, api: 'chat' },
  { re: /\/v1\/responses\b/g, api: 'responses' },
];

function key(name) { return new RegExp('(?:["\']?\\b' + name + '\\b["\']?)\\s*[:=](?!=)', 'g'); }
const P = {
  presence: key('(?:presence_penalty|presencePenalty)'),
  frequency: key('(?:frequency_penalty|frequencyPenalty)'),
  stop: key('(?:stop|stop_sequences|stopSequences)'),
  search: /\b(search_parameters|searchParameters|SearchParameters)\b/g,
  reasoningKw: /(?:^|[,(\s])reasoning\s*=(?!=)/g,
  effort: /\b(?:reasoning_effort|reasoningEffort|effort)\b["']?\s*[:=]\s*["']([a-z]+)["']/g,
  tool: new RegExp('(?:type["\']?\\s*[:=]\\s*["\'](' + SERVER_TOOLS.join('|') + ')["\'])|\\b(' + SERVER_TOOLS.filter((t) => t !== 'mcp').join('|') + ')\\s*\\(|tools\\.(webSearch|xSearch|codeExecution|collectionsSearch|mcp(?:Server)?)\\s*\\(', 'g'),
};

function baseModel(slug) { return slug.replace(/-latest$/, ''); }

// CG030 needs an actual request option. A mention in a prompt, a commented
// example or a nested tool schema cannot establish the number of turns.
function hasTurnLimit(block) {
  if (block.approx) {
    // Raw HTTP is approximate. Look for a positive property in this window
    // only, never a cap elsewhere in the file.
    return /[,{]\s*["']?(?:max_turns|maxTurns)["']?\s*:\s*[1-9]\d*\s*[,}]/.test(block.body);
  }
  const pattern = /#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\.|[^\x60\\])*\x60|[\w$]+|\S/g;
  const tokens = block.body.match(pattern).filter(t => !/^(#|\/\/|\/\*)/.test(t));
  const keyAt = i => tokens[i]?.replace(/^["']|["']$/g, '');
  const options = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '(' || t === '[' || t === '{') {
      const wrapper = [':', '='].includes(tokens[i - 1]) &&
        ['extra_body', 'extraBody', 'providerOptions', 'xai'].includes(keyAt(i - 2));
      options.push(i === 0 || (options.at(-1) && t === '{' && (i === 1 || wrapper)));
    } else if (t === ')' || t === ']' || t === '}') {
      options.pop();
    } else if (options.at(-1) && ['max_turns', 'maxTurns'].includes(keyAt(i)) &&
      ['(', '{', ','].includes(tokens[i - 1]) && [':', '='].includes(tokens[i + 1]) &&
      /^[1-9]\d*$/.test(tokens[i + 2]) && [',', ')', '}'].includes(tokens[i + 3])) {
      return true;
    }
  }
  return false;
}

/** Scan one file's text. Returns findings. */
export function scanText(text, file, opts = {}) {
  const findings = [];
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const lines = text.split('\n');
  const isXai = XAI_MARKER.test(text);
  const isPy = /\.(py|ipynb)$/i.test(file);
  const add = (rule, line, detail, fix, extra = {}) => {
    const r = RULES[rule];
    const snippet = mask((lines[line - 1] || '').trim()).slice(0, 160);
    findings.push({ rule, severity: r.sev, title: r.title, file, line, snippet, detail, fix, source: SOURCES[r.src], ...extra });
  };

  // 1) Model IDs anywhere (skip comment-only lines).
  lines.forEach((ln, i) => {
    if (COMMENT_LINE.test(ln)) return;
    for (const m of ln.matchAll(SLUG_RE)) {
      const slug = m[1];
      const st = MODEL_STATUS[slug];
      if (!st) continue;
      if (st.kind === 'eol') add('CG001', i + 1, slug + ' reached end of life on ' + st.since + ' and is no longer served. Requests to it fail.', 'Pick a current model (for example grok-4.7) and test the change.', { model: slug });
      else add('CG002', i + 1, slug + ' (retired ' + st.since + ')' + (st.uncertain ? ' was routed to ' : ' is now answered by ') + st.to + (st.billing ? ', ' + st.billing : '') + (st.uncertain ? '. What requests to this ID do now is not documented: test it.' : '. Your code keeps working, but the model and the price are not the ones it names.'), 'Choose the replacement on purpose and set it in "model" (and the reasoning effort you want).', { model: slug });
    }
  });

  // 2) Hard-coded xAI keys (any line, comments included). The key itself is never stored.
  lines.forEach((ln, i) => {
    for (const m of ln.matchAll(XAI_KEY)) if (looksLikeRealXaiKey(m[1])) add('CG050', i + 1, 'A string that looks like a real xAI API key (' + (m[0].length) + ' characters, shown masked) is written in this file. Anyone who can read the file can spend on your account.', 'Revoke the key in the xAI console, create a new one, and read it from an environment variable (XAI_API_KEY) instead.');
  });

  if (!isXai && !opts.assumeXai) return dedupe(findings);

  // 3) Call sites.
  const blocks = [];
  for (const c of CALLS) {
    for (const m of text.matchAll(c.re)) {
      const open = m.index + m[0].length - 1;
      const close = matchParen(text, open);
      if (close < 0) continue;
      const body = text.slice(open, close + 1);
      if (c.api === 'aisdk' && !/\bxai(?:\.\w+)?\s*\(|grok-\d/.test(body)) continue;
      let api = c.api;
      if (api === 'aisdk') api = /\bxai\.chat\s*\(/.test(body) ? 'chat' : 'responses';
      blocks.push({ api, sdk: c.sdk, start: open, end: close, body, line: lineOf(starts, m.index) });
    }
  }
  for (const u of URL_CALLS) {
    for (const m of text.matchAll(u.re)) {
      const l = lineOf(starts, m.index);
      if (blocks.some((b) => m.index >= b.start && m.index <= b.end)) continue;
      const from = starts[Math.max(0, l - 21)];
      const to = l + 30 < starts.length ? starts[l + 30] : text.length;
      blocks.push({ api: u.api, sdk: 'http', start: from, end: to, body: text.slice(from, to), line: l, approx: true });
    }
  }

  for (const b of blocks) {
    const blockXai = isXai || /grok-\d/.test(b.body);
    if (!blockXai) continue;
    const at = (idx) => lineOf(starts, b.start + idx);
    const models = [...b.body.matchAll(SLUG_RE)].map((m) => baseModel(m[1]));
    const model = models[0];
    const info = model ? REASONING[model] : undefined;
    const efforts = [...b.body.matchAll(P.effort)].map((m) => ({ v: m[1], i: m.index }));
    const effort = efforts[0]?.v;
    const apiName = b.api === 'chat' ? 'Chat Completions' : b.api === 'responses' ? 'Responses API' : 'xAI SDK chat';

    if (b.api === 'chat') add('CG040', b.line, 'This call uses Chat Completions. xAI marks it deprecated: it still works, but new features (server-side tools, stored conversations, encrypted reasoning) come to the Responses API first.', 'When you next touch this code, move to POST /v1/responses (messages → input, max_tokens → max_output_tokens). Guide: ' + SOURCES.migrate);

    for (const m of b.body.matchAll(P.search)) add('CG010', at(m.index), 'This request sets ' + m[1] + ' (Live Search). xAI removed Live Search: requests that still send it fail (410 Gone, "Live search is deprecated. Please switch to the Agent Tools API").', 'Delete ' + m[1] + ' and add the server-side tools instead: tools=[{"type":"web_search"}] and/or {"type":"x_search"} on the Responses API, with max_turns set.');

    for (const [k, label] of [['presence', 'presence_penalty'], ['frequency', 'frequency_penalty']]) {
      for (const m of b.body.matchAll(P[k])) {
        if (b.api === 'chat') add('CG020', at(m.index), label + ' is not supported by current Grok models. On Chat Completions the request returns HTTP 400.', 'Remove ' + label + ' from the request (also from shared defaults or wrappers that add it).', { param: label });
        else if (b.api === 'responses') add('CG024', at(m.index), label + ' is accepted by the Responses API but ignored by current Grok models, so it does nothing.', 'Remove it to avoid confusion.');
      }
    }
    for (const m of b.body.matchAll(P.stop)) {
      if (b.api === 'chat') {
        const reasoning = info ? (info.always || (!info.never && effort !== 'none')) : undefined;
        if (reasoning === false) continue;
        if (reasoning) add('CG021', at(m.index), '"stop" is not supported by reasoning models, and ' + model + ' reasons' + (info && !info.always ? ' unless reasoning effort is "none"' : '') + '. On Chat Completions the request returns HTTP 400.', 'Remove "stop", or cut the text yourself after the reply arrives.', { model });
        else add('CG021', at(m.index), '"stop" is rejected by Grok reasoning models (HTTP 400 on Chat Completions). call-gauge could not tell which model this call uses' + (model ? ' (' + model + ')' : '') + '.', 'If the model can reason, remove "stop".', { model, severityOverride: 'WARN' });
      } else if (b.api === 'responses') add('CG024', at(m.index), '"stop" is accepted by the Responses API but ignored by Grok reasoning models.', 'Remove it, or cut the text yourself after the reply arrives.');
    }
    if (info && info.efforts && effort && !info.efforts.includes(effort)) add('CG022', at(efforts[0].i), 'Reasoning effort "' + effort + '" is not in the documented values for ' + model + ' (' + info.efforts.join(', ') + ')' + (info.always ? '; reasoning cannot be turned off on this model' : '') + '.', 'Use one of: ' + info.efforts.join(', ') + '.', { model });
    if (info && info.efforts === null && effort) add('CG022', at(efforts[0].i), 'Reasoning effort is set, but ' + model + ' has no documented effort setting; an xAI-using app reported HTTP 400 "does not support parameter reasoningEffort" for this kind of model.', 'Remove the effort setting for this model, or use a model with documented effort levels.', { model });
    if (isPy && b.sdk === 'openai' && b.api === 'chat') {
      for (const m of b.body.matchAll(P.reasoningKw)) add('CG023', at(m.index), 'The OpenAI Python SDK raises TypeError for unknown keyword arguments, so reasoning=... stops the call before it is sent.', 'Use reasoning_effort="low" (Chat Completions), or pass it as extra_body={"reasoning": {...}}, or move to client.responses.create(..., reasoning={...}).');
    }
    const tools = [...b.body.matchAll(P.tool)];
    if (tools.length && b.api !== 'chat' && !hasTurnLimit(b)) {
      const names = [...new Set(tools.map((m) => m[1] || m[2] || m[3]))].join(', ');
      add('CG030', at(tools[0].index), 'This ' + apiName + ' call enables server-side tools (' + names + '). A positive max_turns could not be confirmed. Each turn may run several billable tool calls.', 'Check the runtime limit or set a positive max_turns. Use --estimate with the expected number of tool calls per request to check the cost.');
    }
  }
  return dedupe(findings);
}

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const f of list) {
    if (f.severityOverride) { f.severity = f.severityOverride; delete f.severityOverride; }
    const k = f.rule + '|' + f.file + '|' + (f.cell || '') + '|' + f.line + '|' + (f.model || '') + '|' + (f.param || '');
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(f);
  }
  return out;
}

/** Code cells of a Jupyter notebook (1-based cell numbers), or null if it is not valid JSON. */
export function notebookCells(text) {
  let nb;
  try { nb = JSON.parse(text); } catch { return null; }
  if (!nb || !Array.isArray(nb.cells)) return null;
  const out = [];
  nb.cells.forEach((c, i) => { if (c && c.cell_type === 'code') out.push({ n: i + 1, code: Array.isArray(c.source) ? c.source.join('') : String(c.source || '') }); });
  return out;
}

const ORDER = { FAIL: 0, WARN: 1, INFO: 2 };

/** Scan a folder or file. */
export function scan(root, opts = {}) {
  const abs = path.resolve(root);
  const skipped = { tests: 0 };
  const files = listFiles(abs, opts, skipped);
  const singleFile = statSync(abs).isFile();
  const base = singleFile ? path.dirname(abs) : abs;
  let previousReports = 0;
  let findings = [];
  let xaiFiles = 0;
  let read = 0;
  const modelsSeen = new Map();
  for (const f of files) {
    let text;
    try { if (statSync(f).size > MAX_BYTES) continue; text = readFileSync(f, 'utf8'); } catch { continue; }
    if (text.includes('\u0000')) continue;
    if (!singleFile && opts.skipReport?.(f, text)) { previousReports++; continue; }
    read++;
    const rel = path.relative(base, f).split(path.sep).join('/') || path.basename(f);
    if (XAI_MARKER.test(text)) xaiFiles++;
    if (/\.ipynb$/i.test(f)) {
      const cells = notebookCells(text);
      if (cells) {
        const nbXai = XAI_MARKER.test(cells.map((c) => c.code).join('\n'));
        for (const c of cells) findings.push(...scanText(c.code, rel + '#cell' + c.n, { ...opts, assumeXai: opts.assumeXai || nbXai }).map((x) => ({ ...x, file: rel, cell: c.n })));
        for (const c of cells) c.code.split('\n').forEach((ln) => { if (COMMENT_LINE.test(ln)) return; for (const m of ln.matchAll(SLUG_RE)) if (/\d/.test(m[1]) && !modelsSeen.has(m[1])) modelsSeen.set(m[1], { file: rel, line: 1, cell: c.n }); });
        continue;
      }
    }
    findings.push(...scanText(text, rel, opts));
    text.split('\n').forEach((ln, i) => { if (COMMENT_LINE.test(ln)) return; for (const m of ln.matchAll(SLUG_RE)) if (/\d/.test(m[1]) && !modelsSeen.has(m[1])) modelsSeen.set(m[1], { file: rel, line: i + 1 }); });
  }
  findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
  const counts = { FAIL: 0, WARN: 0, INFO: 0 };
  for (const f of findings) counts[f.severity]++;
  return { root: abs, testFilesSkipped: skipped.tests, filesListed: files.length - previousReports, filesRead: read, xaiFiles, models: [...modelsSeen].map(([id, w]) => ({ id, ...w })), findings, counts };
}
