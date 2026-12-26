// Prices have six fractional digits. Dividing by one million tokens gives
// an exact unit of 10^-12 USD. Never round before summing or comparing a budget.
const MILLION = 1_000_000n;
const COUNTS = ['requests', 'inputTokens', 'cachedInputTokens', 'outputTokens', 'toolCalls'];
const COSTS = ['uncachedInputUsd', 'cachedInputUsd', 'outputUsd', 'toolsUsd', 'totalUsd'];

function check(ok, message) {
  if (!ok) throw new TypeError(message);
}

function fields(obj, allowed, at) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj), at + ' must be an object');
  check(Object.keys(obj).every(k => allowed.includes(k)), at + ' accepts only ' + allowed.join(', '));
}

function count(value, at, min = 0) {
  check(Number.isSafeInteger(value) && value >= min, at + ' must be a safe integer >= ' + min);
  return BigInt(value);
}

function decimal(value, at, places = 6) {
  check(typeof value === 'string' && /^(0|[1-9]\d{0,17})(?:\.\d+)?$/.test(value),
    at + ' must be a nonnegative USD decimal string with up to 18 integer digits');
  const [whole, fraction = ''] = value.split('.');
  check(fraction.length <= places, at + ' supports at most ' + places + ' decimal places');
  return BigInt(whole + fraction.padEnd(places, '0'));
}

function usd(units) {
  const s = units.toString().padStart(13, '0');
  const fraction = s.slice(-12).replace(/0+$/, '');
  return s.slice(0, -12) + (fraction ? '.' + fraction : '');
}

function uniqueName(name, seen, at) {
  check(typeof name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u.test(name) && name === name.trim(),
    at + ' needs a short name using letters, numbers, spaces, periods, underscores or hyphens');
  check(!seen.has(name), at + ' has a duplicate name');
  seen.add(name);
}

function summary(row) {
  return Object.fromEntries([
    ...COUNTS.map(k => [k, String(row[k])]),
    ...COSTS.map(k => [k, usd(row[k])]),
  ]);
}

/**
 * Estimate a plan of repeated requests. Inputs and outputs are counts per request.
 * The caller supplies every price. Output counts and USD amounts are exact strings.
 */
export function estimateCost(plan, { budgetUsd } = {}) {
  fields(plan, ['workloads'], 'Plan');
  check(Array.isArray(plan.workloads) && plan.workloads.length > 0, 'workloads must be a non-empty array');
  const limit = budgetUsd === undefined ? undefined : decimal(budgetUsd, 'budgetUsd', 12);
  const totals = Object.fromEntries([...COUNTS, ...COSTS].map(k => [k, 0n]));
  const names = new Set();
  const workloads = plan.workloads.map((w, i) => {
    const at = 'workloads[' + i + ']';
    fields(w, ['name', 'requests', 'inputTokens', 'cachedInputTokens', 'outputTokens', 'usdPerMillion', 'tools'], at);
    uniqueName(w.name, names, at);
    const requests = count(w.requests, at + '.requests', 1);
    const input = count(w.inputTokens, at + '.inputTokens');
    const cached = w.cachedInputTokens === undefined ? 0n : count(w.cachedInputTokens, at + '.cachedInputTokens');
    check(cached <= input, at + '.cachedInputTokens cannot exceed inputTokens');
    const output = count(w.outputTokens, at + '.outputTokens');
    const rates = w.usdPerMillion;
    fields(rates, ['input', 'cached', 'output'], at + '.usdPerMillion');
    const inputRate = decimal(rates.input, at + '.usdPerMillion.input');
    const cacheRate = !cached && rates.cached === undefined ? 0n : decimal(rates.cached, at + '.usdPerMillion.cached');
    const outputRate = decimal(rates.output, at + '.usdPerMillion.output');
    const row = {
      requests, inputTokens: input * requests, cachedInputTokens: cached * requests, outputTokens: output * requests,
      uncachedInputUsd: (input - cached) * inputRate * requests,
      cachedInputUsd: cached * cacheRate * requests,
      outputUsd: output * outputRate * requests,
      toolCalls: 0n, toolsUsd: 0n,
    };

    const toolNames = new Set();
    check(w.tools === undefined || Array.isArray(w.tools), at + '.tools must be an array');
    const tools = (w.tools ?? []).map((tool, j) => {
      const where = at + '.tools[' + j + ']';
      fields(tool, ['name', 'calls', 'usdPerCall'], where);
      uniqueName(tool.name, toolNames, where);
      const calls = count(tool.calls, where + '.calls') * requests;
      const cost = calls * decimal(tool.usdPerCall, where + '.usdPerCall') * MILLION;
      row.toolCalls += calls;
      row.toolsUsd += cost;
      return { name: tool.name, calls: String(calls), usdPerCall: tool.usdPerCall, totalUsd: usd(cost) };
    });
    row.totalUsd = row.uncachedInputUsd + row.cachedInputUsd + row.outputUsd + row.toolsUsd;
    for (const k of Object.keys(totals)) totals[k] += row[k];
    return { name: w.name, ...summary(row), perRequestUsd: usd(row.totalUsd / requests), usdPerMillion: { ...rates }, tools };
  });
  const report = {
    schemaVersion: 1, kind: 'cost-estimate', currency: 'USD',
    basis: 'Supplied counts and prices only. Input includes cached tokens. Tool calls are counted separately. Actual charges may differ.',
    workloads, totals: summary(totals),
  };
  if (limit !== undefined) {
    const difference = totals.totalUsd - limit;
    report.budget = { limitUsd: usd(limit), exceeded: difference > 0n,
      ...(difference > 0n ? { overUsd: usd(difference) } : { remainingUsd: usd(-difference) }) };
  }
  return report;
}
