import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { estimateCost } from './cost.mjs';

const header = report => (report.example ? 'Example with synthetic prices and counts. ' : '') +
  'Estimated cost in USD for ' + report.totals.requests + ' requests';
const budgetLine = b => b.exceeded ? 'Over the $' + b.limitUsd + ' budget by $' + b.overUsd
  : '$' + b.remainingUsd + ' remaining from the $' + b.limitUsd + ' budget';

export function renderCostText(report, { quiet } = {}) {
  const t = report.totals;
  const out = [header(report) + ' = $' + t.totalUsd];
  if (report.budget) out.push(budgetLine(report.budget));
  if (!quiet) {
    out.push('', t.inputTokens + ' input tokens including ' + t.cachedInputTokens + ' cached, ' +
      t.outputTokens + ' output tokens, ' + t.toolCalls + ' tool calls',
      'Uncached input $' + t.uncachedInputUsd + ' + cached input $' + t.cachedInputUsd +
      ' + output $' + t.outputUsd + ' + tools $' + t.toolsUsd, '');
    for (const w of report.workloads) {
      out.push(w.name + '   ' + w.requests + ' × $' + w.perRequestUsd + ' = $' + w.totalUsd);
      for (const tool of w.tools) out.push('  including ' + tool.calls + ' ' + tool.name + ' calls at $' + tool.usdPerCall + ' = $' + tool.totalUsd);
    }
    out.push('', report.basis);
  }
  return out.join('\n') + '\n';
}

export function renderCostMarkdown(report) {
  const t = report.totals;
  const out = ['# ' + header(report), '', '**Total $' + t.totalUsd + '**', ''];
  if (report.budget) out.push(budgetLine(report.budget), '');
  out.push(report.basis, '', '| Workload | Requests | Uncached input | Cached input | Output | Tools | Per request | Total |',
    '|---|---:|---:|---:|---:|---:|---:|---:|');
  const row = (name, w, perRequest) => '| ' + name + ' | ' + w.requests + ' | $' + w.uncachedInputUsd +
    ' | $' + w.cachedInputUsd + ' | $' + w.outputUsd + ' | $' + w.toolsUsd + ' | ' + perRequest + ' | $' + w.totalUsd + ' |';
  for (const w of report.workloads) out.push(row(w.name, w, '$' + w.perRequestUsd));
  out.push(row('**Total**', t, '—'), '', '## Volumes and prices', '');
  for (const w of report.workloads) {
    const r = w.usdPerMillion;
    out.push('### ' + w.name, '', '- ' + w.inputTokens + ' input tokens including ' + w.cachedInputTokens + ' cached, ' + w.outputTokens + ' output tokens.',
      '- Per million tokens, $' + r.input + ' for uncached input, ' +
      (r.cached === undefined ? '' : '$' + r.cached + ' for cached input, ') + '$' + r.output + ' for output.');
    for (const tool of w.tools) out.push('- ' + tool.name + ' × ' + tool.calls + ' calls at $' + tool.usdPerCall + ' = $' + tool.totalUsd);
    out.push('');
  }
  return out.join('\n');
}

function readPlan(file) {
  let data;
  try {
    const info = statSync(file);
    if (!info.isFile() || info.size > 1_000_000) throw new Error();
    data = readFileSync(file, 'utf8');
  } catch { throw new Error('Expected a readable JSON file up to 1 MB'); }
  try { return JSON.parse(data.replace(/^\uFEFF/, '')); }
  catch { throw new Error('Invalid JSON in the cost plan'); }
}

// The estimator is a separate mode. It reads the plan only and never scans the working directory.
export function runEstimate(opts, io) {
  try {
    const plan = readPlan(opts.estimateDemo ? new URL('../fixtures/cost/example.json', import.meta.url) : opts.estimate);
    const report = estimateCost(plan, { budgetUsd: opts.budgetUsd });
    if (opts.estimateDemo) report.example = true;
    const json = opts.json && JSON.stringify(report, null, 2) + '\n';
    const files = [];
    if (opts.md) files.push([opts.md, renderCostMarkdown(report)]);
    if (opts.json && opts.json !== '-') files.push([opts.json, json]);
    const targets = new Set();
    for (const [file] of files) {
      const target = path.resolve(file);
      if (existsSync(target) || targets.has(target)) throw new Error('Choose a new, distinct file for each cost report');
      targets.add(target);
    }
    for (const [file, body] of files) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, body, { flag: 'wx' });
    }
    const text = renderCostText(report, opts);
    if (opts.json === '-') { io.out(json); io.err(text); }
    else io.out(text);
    return report.budget?.exceeded ? 1 : 0;
  } catch (e) {
    io.err('call-gauge: ' + (e.code ? 'Cannot write the cost report' : e.message) + '\n');
    return 3;
  }
}
