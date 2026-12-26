import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { estimateCost, renderCostText, renderCostMarkdown, scanText } from '../src/index.mjs';
import { ROOT, run, tmpProject } from './helpers.mjs';

const sample = readFileSync(path.join(ROOT, 'fixtures/cost/example.json'), 'utf8');
const plan = () => JSON.parse(sample);

test('CG030 requires a positive turn limit in the request options', () => {
  const findings = arg => scanText('provider="xai"\nclient.responses.create(tools=[{"type": "web_search"}], ' + arg + ')',
    'example.py', { assumeXai: true }).filter(x => x.rule === 'CG030');
  for (const arg of [
    'input="set max_turns=2"', 'input="""text, max_turns=2, more"""',
    '# max_turns=2\n', 'metadata={"max_turns":2}', 'max_turns=None',
    'max_turns=0', 'max_turns=-2', 'max_turns=2-2', 'max_turns=limit',
  ]) assert.equal(findings(arg).length, 1, arg);
  for (const arg of ['max_turns=2', 'max_turns = 3,', 'extra_body={"max_turns": 4}']) {
    assert.equal(findings(arg).length, 0, arg);
  }
});

test('CG030 keeps adjacent SDK calls separate and handles quoted and nested options', () => {
  const call = arg => 'xai().responses.create({ tools: [{type: "web_search"}], ' + arg + ' })';
  const code = [call('"maxTurns": 2'), call('input: "maxTurns", /* maxTurns: 1 */'),
    call('providerOptions: {xai: {maxTurns: 3}}'), call('input: [{maxTurns: 3}]')].join('\n');
  const list = scanText(code, 'example.ts', { assumeXai: true }).filter(x => x.rule === 'CG030');
  assert.deepEqual(list.map(x => x.line), [2, 4]);
});

test('CG030 ignores turn limits far outside a raw request window', () => {
  const body = 'provider="xai"\n/v1/responses\n{"tools":[{"type":"web_search"}]';
  const findings = suffix => scanText(body + suffix, 'example.sh', { assumeXai: true }).filter(x => x.rule === 'CG030');
  assert.equal(findings(',"max_turns":2}').length, 0);
  assert.equal(findings('}' + '\n'.repeat(70) + '{"max_turns":2}').length, 1);
});

test('the bundled plan counts cached tokens once and includes tool calls in the subtotal', () => {
  const report = estimateCost(plan());
  assert.deepEqual(report.totals, {
    requests: '1200', inputTokens: '1500000', cachedInputTokens: '200000', outputTokens: '350000',
    toolCalls: '2000', uncachedInputUsd: '2', cachedInputUsd: '0.05', outputUsd: '1.6',
    toolsUsd: '10', totalUsd: '13.65',
  });
  assert.equal(report.workloads[0].perRequestUsd, '0.01245');
  assert.equal(report.workloads[1].perRequestUsd, '0.006');
  assert.equal(report.budget, undefined);
  assert.match(renderCostText(report), /2000 search calls/);
  assert.match(renderCostMarkdown(report), /\$13\.65/);
  assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
});

test('parallel tool calls have independent prices even when every input token is cached', () => {
  const w = plan().workloads[0];
  w.cachedInputTokens = w.inputTokens;
  w.tools.push({ name: 'lookup-2', calls: 5, usdPerCall: '0.000001' });
  const { totals } = estimateCost({ workloads: [w] });
  assert.equal(totals.uncachedInputUsd, '0');
  assert.equal(totals.cachedInputUsd, '0.3');
  assert.equal(totals.toolCalls, '7000');
  assert.equal(totals.toolsUsd, '10.005');
  assert.equal(totals.totalUsd, '11.305');
});

test('fractional microdollars survive aggregation and budget comparison', () => {
  const tiny = { workloads: [{ name: '短文', requests: 3, inputTokens: 1, outputTokens: 0,
    usdPerMillion: { input: '0.000001', output: '0' } }] };
  const report = estimateCost(tiny, { budgetUsd: '0.000000000002' });
  assert.equal(report.workloads[0].perRequestUsd, '0.000000000001');
  assert.equal(report.totals.totalUsd, '0.000000000003');
  assert.equal(report.budget.overUsd, '0.000000000001');
  assert.equal(estimateCost(tiny, { budgetUsd: report.totals.totalUsd }).budget.exceeded, false);
  tiny.workloads[0].requests = Number.MAX_SAFE_INTEGER;
  tiny.workloads[0].inputTokens = 7;
  const big = estimateCost(tiny);
  assert.equal(big.totals.inputTokens, '63050394783186937');
  assert.equal(big.totals.totalUsd, '63050.394783186937');
});

test('malformed or incomplete plans never silently use a zero price', () => {
  const w = plan().workloads[0];
  for (const changes of [
    { requests: 0 }, { inputTokens: -1 }, { outputTokens: 0.5 }, { requests: 2 ** 53 },
    { inputTokens: 100 }, { cachedInputTokens: null }, { usdPerMillion: { input: '1', output: '1' } },
    { name: 'name | table' }, { tools: null }, { tools: [w.tools[0], w.tools[0]] },
    { tools: [{ name: 'search', calls: 2 }] }, { toolCalls: 2 },
  ]) assert.throws(() => estimateCost({ workloads: [{ ...w, ...changes }] }), /workloads\[0\]/);
  for (const input of [1.25, '1e-4', '-1', 'Infinity', '0.0000001', '1.', '']) {
    const p = plan();
    p.workloads[0].usdPerMillion.input = input;
    assert.throws(() => estimateCost(p), /usdPerMillion\.input/);
  }
  assert.throws(() => estimateCost({ workloads: [w, w] }), /duplicate/);
  assert.throws(() => estimateCost({ workloads: [] }), /non-empty/);
  assert.throws(() => estimateCost(plan(), { budgetUsd: '1.0000000000001' }), /12 decimal places/);
});

test('the estimate CLI writes pure JSON to stdout and uses an exact inclusive budget', () => {
  const cwd = tmpProject({ 'plan.json': '\uFEFF' + sample });
  const args = ['--estimate', 'plan.json', '--json', '-', '--budget-usd'];
  const equal = run([...args, '13.65'], { cwd });
  assert.equal(equal.code, 0, equal.err);
  assert.match(equal.err, /\$0 remaining/);
  assert.deepEqual(JSON.parse(equal.out), estimateCost(plan(), { budgetUsd: '13.65' }));
  const over = run([...args, '13.649999999999', '--quiet'], { cwd });
  assert.equal(over.code, 1, over.err);
  assert.equal(JSON.parse(over.out).budget.overUsd, '0.000000000001');
  assert.match(over.err, /Over the/);
});

test('estimate demo can run outside the package and save Markdown and JSON', () => {
  const cwd = tmpProject({});
  const r = run(['--estimate-demo', '--md', 'reports/cost.md', '--json', 'reports/cost.json'], { cwd });
  assert.equal(r.code, 0, r.err);
  const report = JSON.parse(readFileSync(path.join(cwd, 'reports/cost.json')));
  assert.equal(report.example, true);
  assert.equal(report.kind, 'cost-estimate');
  assert.equal(readFileSync(path.join(cwd, 'reports/cost.md'), 'utf8'), renderCostMarkdown(report));
  assert.match(r.out, /synthetic/);
});

test('estimate files never replace the source plan or another report', () => {
  const cwd = tmpProject({ 'plan.json': sample, 'saved.md': 'keep' });
  for (const args of [
    ['--json', 'plan.json'], ['--json', 'new.json', '--md', 'saved.md'],
    ['--md', './new.json', '--json', 'new.json'],
  ]) assert.equal(run(['--estimate', 'plan.json', ...args], { cwd }).code, 3);
  assert.equal(readFileSync(path.join(cwd, 'plan.json'), 'utf8'), sample);
  assert.equal(readFileSync(path.join(cwd, 'saved.md'), 'utf8'), 'keep');
  assert.equal(existsSync(path.join(cwd, 'new.json')), false);
});

test('estimate mode rejects invalid input and scan options without echoing plan content', () => {
  const cwd = tmpProject({ 'bad.json': '{"workloads":truncated-example' });
  for (const args of [
    ['--estimate', 'bad.json'], ['--estimate'], ['--estimate', 'missing.json'],
    ['--estimate-demo', '--demo'], ['--estimate-demo', '.'], ['--estimate-demo', '--fail-on', 'warn'],
    ['--estimate-demo', '--budget-usd', 'NaN'], ['--budget-usd', '0'],
  ]) {
    const r = run(args, { cwd });
    assert.equal(r.code, 3, args.join(' '));
    assert.doesNotMatch(r.err, /truncated-example|at file:/);
  }
});
