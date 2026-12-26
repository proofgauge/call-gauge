#!/usr/bin/env node
// call-gauge command line.
import { saveReports, skipOldReports } from './outputs.mjs';
import { existsSync, statSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scan } from './scan.mjs';
import { renderText, renderJson, renderMarkdown, renderSarif, renderAnnotations, verdict } from './report.mjs';
import { RULES, RULES_DATE, SOURCES } from './rules.mjs';
import { DISCLAIMER, VERSION } from './disclaimer.mjs';

export const PKG_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEMO_DIR = path.join(PKG_DIR, 'fixtures', 'demo');

const HELP = 'call-gauge ' + VERSION + ' - will your Grok / xAI API calls still work, and what will they cost?\n\n' +
'Reads your code (offline) and finds xAI API calls that use retired models, removed Live Search,\n' +
'parameters Grok rejects, uncapped server-side tool loops, and API keys written in code.\n\n' +
'Usage:\n' +
'  call-gauge [folder]            check a folder (default: the current folder)\n' +
'  call-gauge --demo              check the bundled sample project\n' +
'  call-gauge --estimate <file>   estimate USD from a local JSON plan, without scanning code\n' +
'  call-gauge --estimate-demo     try the synthetic cost plan\n' +
'  call-gauge -i                  guided mode (questions and answers)\n\n' +
'Options:\n' +
'  --budget-usd <amount>  in estimate mode exit 1 if the total exceeds this budget\n' +
'  --json [file|-]     save JSON (- prints JSON on stdout, the text report goes to stderr)\n' +
'  --md [file]         save a Markdown report (default call-gauge-report.md)\n' +
'  --sarif [file]      save SARIF for GitHub code scanning (default call-gauge.sarif)\n' +
'  --annotations       print GitHub Actions annotations (automatic when GITHUB_ACTIONS=true, except with --json -)\n' +
'  --no-annotations    never print them\n' +
'  --fail-on <level>   exit 1 when a finding of this level or worse exists: fail (default), warn, info, none\n' +
'  --include-docs      also read .md / .rst / .txt files (example code in docs)\n' +
'  --include-tests     also read test files and folders (skipped by default: tests often use old IDs on purpose)\n' +
'  --quiet             hide INFO items and source links\n' +
'  --live              also ask api.x.ai which model IDs your key can use (needs XAI_API_KEY; sends one GET /v1/models)\n' +
'  --list-rules        show every rule and its source\n' +
'  --explain <rule>    explain one rule, e.g. --explain CG030\n' +
'  --version, --help\n\n' +
'Exit codes: 0 OK, 1 over budget or findings at or above --fail-on, 2 --live failed, 3 usage error.\n';

export function parseArgs(argv) {
  const o = { root: undefined, failOn: 'fail' };
  const takesOptional = (i) => argv[i + 1] !== undefined && (argv[i + 1] === '-' || !argv[i + 1].startsWith('-'));
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--version' || a === '-v') o.version = true;
    else if (a === '--demo') o.demo = true;
    else if (a === '--estimate' || a === '--estimate-demo') {
      if (o.estimate || o.estimateDemo) throw new Error('Choose one cost plan');
      if (a === '--estimate-demo') o.estimateDemo = true;
      else {
        if (!takesOptional(i) || !argv[i + 1] || argv[i + 1] === '-') throw new Error('--estimate needs a JSON file');
        o.estimate = argv[++i];
      }
    }
    else if (a === '--budget-usd') {
      if (o.budgetUsd !== undefined || !takesOptional(i)) throw new Error('--budget-usd needs one USD amount');
      o.budgetUsd = argv[++i];
    }
    else if (a === '-i' || a === '--interactive') o.interactive = true;
    else if (a === '--quiet' || a === '-q') o.quiet = true;
    else if (a === '--include-docs') o.includeDocs = true;
    else if (a === '--include-tests') o.includeTests = true;
    else if (a === '--annotations') o.annotations = true;
    else if (a === '--no-annotations') o.annotations = false;
    else if (a === '--live') o.live = true;
    else if (a === '--list-rules') o.listRules = true;
    else if (a === '--explain') { o.explain = argv[++i]; if (!o.explain) throw new Error('--explain needs a rule id, e.g. CG030'); }
    else if (a === '--fail-on') { o.failOn = argv[++i]; if (!['fail', 'warn', 'info', 'none'].includes(o.failOn)) throw new Error('--fail-on must be fail, warn, info or none'); }
    else if (a === '--json') o.json = takesOptional(i) ? argv[++i] : 'call-gauge-report.json';
    else if (a === '--md') o.md = takesOptional(i) ? argv[++i] : 'call-gauge-report.md';
    else if (a === '--sarif') o.sarif = takesOptional(i) ? argv[++i] : 'call-gauge.sarif';
    else if (a.startsWith('-')) throw new Error('Unknown option: ' + a + ' (see --help)');
    else if (o.root === undefined) o.root = a;
    else throw new Error('Only one folder can be checked at a time.');
  }
  if (o.md === '-' || o.sarif === '-') throw new Error('Use --json - for stdout and files for other formats');
  if (o.estimate || o.estimateDemo) {
    const allowed = ['estimate', 'estimateDemo', 'budgetUsd', 'json', 'md', 'quiet', 'help', 'version', 'failOn', 'root'];
    if (o.root !== undefined || argv.includes('--fail-on') || Object.keys(o).some(k => !allowed.includes(k))) {
      throw new Error('Use --estimate separately from scan options. Supported options are --budget-usd, --json, --md and --quiet');
    }
  } else if (o.budgetUsd !== undefined) throw new Error('--budget-usd needs --estimate or --estimate-demo');
  return o;
}

export function exitCodeFor(res, failOn) {
  if (failOn === 'none') return 0;
  const limit = { fail: ['FAIL'], warn: ['FAIL', 'WARN'], info: ['FAIL', 'WARN', 'INFO'] }[failOn];
  return res.findings.some((f) => limit.includes(f.severity)) ? 1 : 0;
}

export function explainRule(id) {
  const r = RULES[String(id).toUpperCase()];
  if (!r) return 'Unknown rule: ' + id + '. Rules: ' + Object.keys(RULES).join(', ') + '\n';
  return String(id).toUpperCase() + ' (' + r.sev + '): ' + r.title + '\nSource: ' + SOURCES[r.src] + '\nRules as of ' + RULES_DATE + '. Full list with examples: https://github.com/proofgauge/call-gauge/blob/main/docs/rules.md\n';
}

export async function main(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s), env: process.env }) {
  let o;
  try { o = parseArgs(argv); } catch (e) { io.err('call-gauge: ' + e.message + '\n'); return 3; }
  if (o.help) { io.out(HELP); return 0; }
  if (o.version) { io.out(VERSION + '\n'); return 0; }
  if (o.estimate || o.estimateDemo) {
    const { runEstimate } = await import('./cost-report.mjs');
    return runEstimate(o, io);
  }
  if (o.listRules) { io.out(Object.keys(RULES).map((id) => explainRule(id)).join('\n')); return 0; }
  if (o.explain) { io.out(explainRule(o.explain)); return RULES[String(o.explain).toUpperCase()] ? 0 : 3; }
  if (o.interactive) { const { guided } = await import('./guided.mjs'); return guided(); }
  const root = o.demo ? DEMO_DIR : (o.root || '.');
  if (!existsSync(root)) { io.err('call-gauge: not found: ' + root + '\n'); return 3; }
  const res = scan(root, { includeDocs: o.includeDocs, includeTests: o.includeTests, skipReport: skipOldReports(o) });
  let code = 0;
  let liveNote;
  if (o.live) {
    const { fetchModelIds, applyLive } = await import('./live.mjs');
    try { const ids = await fetchModelIds(io.env.XAI_API_KEY); const n = applyLive(res, ids); liveNote = 'Live check: ' + ids.size + ' model IDs/aliases listed for your key; ' + n + ' ID(s) in your code are not among them.'; }
    catch (e) { liveNote = 'Live check failed: ' + e.message; code = 2; }
  }
  const display = o.demo ? 'bundled demo (fixtures/demo)' : root;
  const text = renderText(res, { quiet: o.quiet, displayRoot: display }) + (liveNote ? '\n' + liveNote + '\n' : '');
  if (o.json === '-') { io.out(renderJson(res, { live: liveNote })); io.err(text); }
  else io.out(text);
  const files = [];
  if (o.json && o.json !== '-') files.push([o.json, renderJson(res, { live: liveNote }), 'json']);
  if (o.md) files.push([o.md, renderMarkdown(res), 'md']);
  if (o.sarif) files.push([o.sarif, renderSarif(res), 'sarif']);
  try { saveReports(files, { input: root }); }
  catch (e) { io.err('call-gauge: ' + e.message + '\n'); return 3; }
  for (const [file] of files) io.err('Saved ' + file + '\n');
  if (o.json !== '-' && (o.annotations === true || (o.annotations === undefined && io.env.GITHUB_ACTIONS === 'true'))) {
    let prefix = '';
    if (!o.demo && io.env.GITHUB_WORKSPACE) { const r = path.relative(io.env.GITHUB_WORKSPACE, path.resolve(root)); prefix = r && statSync(root).isDirectory() ? r.split(path.sep).join('/') + '/' : ''; }
    io.out(renderAnnotations(res, prefix));
  }
  if (o.demo) return code;
  return exitCodeFor(res, o.failOn) || code;
}

const invoked = (() => { try { return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (invoked) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
