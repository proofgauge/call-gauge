import test from 'node:test';
import assert from 'node:assert/strict';
import { scanText, matchParen, notebookCells, scan } from '../src/scan.mjs';
import { mask } from '../src/mask.mjs';
import { tmpProject, fakeKey } from './helpers.mjs';

const XAI = 'client = OpenAI(api_key=os.environ["XAI_API_KEY"], base_url="https://api.x.ai/v1")\n';
const rules = (fs) => fs.map((f) => f.rule + ':' + f.severity).sort();

test('retired model ID is WARN with the redirect target and price', () => {
  const f = scanText('model = "grok-3"\n', 'a.py');
  assert.deepEqual(rules(f), ['CG002:WARN']);
  assert.match(f[0].detail, /grok-4\.3/);
  assert.match(f[0].detail, /\$1\.25/);
});

test('end-of-life model ID is FAIL', () => {
  assert.deepEqual(rules(scanText('agent: grok-build-0.1\n', 'c.yaml')), ['CG001:FAIL']);
});

test('grok-code-fast-1 says the current behaviour is not documented', () => {
  const f = scanText('m = "grok-code-fast-1"', 'a.py');
  assert.equal(f[0].rule, 'CG002');
  assert.match(f[0].detail, /not documented/);
});

test('current models, -latest aliases, longer IDs and comments are not flagged', () => {
  const t = '# we used grok-3 before\n// grok-4-0709 was old\nm = "grok-4.7"\nn = "grok-3-mini"\no = "grok-3-latest"\np = "grok-4.3"\n';
  assert.deepEqual(scanText(t, 'a.py'), []);
});

test('penalties on Chat Completions are FAIL, on Responses INFO', () => {
  const chat = XAI + 'c = client.chat.completions.create(model="grok-4.7", messages=m, presence_penalty=0.1, frequency_penalty=0.2)\n';
  assert.deepEqual(rules(scanText(chat, 'a.py')).filter((r) => r !== 'CG040:INFO'), ['CG020:FAIL', 'CG020:FAIL']);
  const resp = XAI + 'r = client.responses.create(model="grok-4.7", input=m, presence_penalty=0.1)\n';
  assert.deepEqual(rules(scanText(resp, 'a.py')), ['CG024:INFO']);
});

test('stop: FAIL for reasoning models, WARN when model unknown, nothing for non-reasoning', () => {
  const mk = (model, extra = '') => XAI + 'c = client.chat.completions.create(model=' + model + ', messages=m, stop=["x"]' + extra + ')\n';
  assert.ok(rules(scanText(mk('"grok-4.7"'), 'a.py')).includes('CG021:FAIL'));
  assert.ok(rules(scanText(mk('MODEL'), 'a.py')).includes('CG021:WARN'));
  assert.ok(!rules(scanText(mk('"grok-4.20-0309-non-reasoning"'), 'a.py')).some((r) => r.startsWith('CG021')));
  assert.ok(!rules(scanText(mk('"grok-4.3"', ', reasoning_effort="none"'), 'a.py')).some((r) => r.startsWith('CG021')));
  assert.ok(rules(scanText(mk('"grok-4.3"'), 'a.py')).includes('CG021:FAIL'));
});

test('search_parameters / searchParameters / SearchParameters are FAIL', () => {
  assert.ok(rules(scanText(XAI + 'c = client.chat.completions.create(model="grok-4.7", messages=m, extra_body={"search_parameters": {"mode": "on"}})\n', 'a.py')).includes('CG010:FAIL'));
  const ts = 'import { xai } from "@ai-sdk/xai";\nawait generateText({ model: xai("grok-4.7"), prompt: p, providerOptions: { xai: { searchParameters: { mode: "auto" } } } });\n';
  assert.ok(rules(scanText(ts, 'a.ts')).includes('CG010:FAIL'));
  const sdk = 'from xai_sdk import Client\nchat = client.chat.create(model="grok-4.7", search_parameters=SearchParameters(mode="auto"))\n';
  assert.ok(rules(scanText(sdk, 'a.py')).includes('CG010:FAIL'));
});

test('reasoning effort values are checked against the documented table', () => {
  const r = (model, eff) => rules(scanText(XAI + 'r = client.responses.create(model="' + model + '", input=m, reasoning={"effort": "' + eff + '"})\n', 'a.py'));
  assert.ok(r('grok-4.7', 'none').includes('CG022:WARN'));
  assert.deepEqual(r('grok-4.7', 'xhigh'), []);
  assert.deepEqual(r('grok-4.3', 'none'), []);
  assert.ok(r('grok-4.5', 'xhigh').includes('CG022:WARN'));
});

test('reasoning= kwarg on Python chat.completions.create is FAIL; on responses.create it is fine', () => {
  assert.ok(rules(scanText(XAI + 'c = client.chat.completions.create(model="grok-4.7", messages=m, reasoning={"effort": "high"})\n', 'a.py')).includes('CG023:FAIL'));
  assert.ok(!rules(scanText(XAI + 'c = client.chat.completions.create(model="grok-4.7", messages=m, extra_body={"reasoning": {"effort": "high"}})\n', 'a.py')).includes('CG023:FAIL'));
  assert.deepEqual(rules(scanText(XAI + 'r = client.responses.create(model="grok-4.7", input=m, reasoning={"effort": "high"})\n', 'a.py')), []);
  // JavaScript object keys are not Python keyword arguments
  assert.ok(!rules(scanText('const c = new OpenAI({ baseURL: "https://api.x.ai/v1" });\nawait c.chat.completions.create({ model: "grok-4.7", messages: m, reasoning_effort: "high" });\n', 'a.js')).includes('CG023:FAIL'));
});

test('server-side tools without max_turns are WARN; with max_turns nothing', () => {
  const base = (extra) => XAI + 'r = client.responses.create(\n  model="grok-4.7",\n  input=m,\n  tools=[{"type": "web_search"}, {"type": "x_search"}],' + extra + '\n)\n';
  const f = scanText(base(''), 'a.py');
  assert.deepEqual(rules(f), ['CG030:WARN']);
  assert.match(f[0].detail, /web_search, x_search/);
  assert.equal(f[0].line, 5);
  assert.deepEqual(scanText(base('\n  max_turns=2,'), 'a.py'), []);
  const sdk = 'from xai_sdk.tools import web_search\nchat = client.chat.create(model="grok-4.7", tools=[web_search()])\n';
  assert.deepEqual(rules(scanText(sdk, 'a.py')), ['CG030:WARN']);
  const fn = XAI + 'r = client.responses.create(model="grok-4.7", input=m, tools=[{"type": "function", "name": "lookup"}])\n';
  assert.deepEqual(scanText(fn, 'a.py'), []);
});

test('curl / raw HTTP requests are checked near the URL', () => {
  const sh = 'curl https://api.x.ai/v1/chat/completions \\\n -H "Authorization: Bearer $XAI_API_KEY" \\\n -d \'{"model": "grok-4.7", "messages": [], "presence_penalty": 1}\'\n';
  assert.deepEqual(rules(scanText(sh, 'a.sh')), ['CG020:FAIL', 'CG040:INFO']);
});

test('non-xAI OpenAI code is left alone', () => {
  const t = 'client = OpenAI()\nc = client.chat.completions.create(model="gpt-5", messages=m, presence_penalty=0.5, stop=["x"])\n';
  assert.deepEqual(scanText(t, 'a.py'), []);
});

test('a real-looking xAI key is FAIL and never appears in the output; placeholders are ignored', () => {
  const k = fakeKey();
  const f = scanText('XAI_API_KEY = "' + k + '"\n', 'a.py');
  assert.deepEqual(rules(f), ['CG050:FAIL']);
  assert.ok(!JSON.stringify(f).includes(k.slice(8)));
  assert.deepEqual(scanText('key = "xai-your-api-key-here"\nkey2 = "xai-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"\n', 'a.py'), []);
});

test('mask hides common secrets', () => {
  const k = fakeKey();
  assert.ok(!mask('a ' + k + ' b').includes(k.slice(6)));
  assert.equal(mask('Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456'), 'Authorization: Bearer ****');
});

test('matchParen skips strings and comments', () => {
  const t = 'f(a, ")", \'(\', # )\n b)';
  assert.equal(matchParen(t, 1), t.length - 1);
  assert.equal(matchParen('g("""a ) b""", c)', 1), 16);
});

test('notebooks: code cells are read and reported by cell', () => {
  const nb = JSON.stringify({ cells: [{ cell_type: 'markdown', source: ['grok-3 is old'] }, { cell_type: 'code', source: ['from xai_sdk import Client\n', 'chat = client.chat.create(model="grok-3",\n', '  tools=[web_search()])\n'] }] });
  assert.equal(notebookCells(nb).length, 1);
  const dir = tmpProject({ 'nb.ipynb': nb });
  const res = scan(dir);
  assert.deepEqual(res.findings.map((f) => f.rule + '@' + f.cell + ':' + f.line).sort(), ['CG002@2:2', 'CG030@2:3']);
});

test('test files, node_modules and real .env files are skipped; .env.example is read', () => {
  const dir = tmpProject({
    'app.py': 'm = "grok-3"\n',
    'tests/test_app.py': 'm = "grok-3"\n',
    'src/app.test.ts': 'const m = "grok-3";\n',
    'node_modules/x/index.js': 'const m = "grok-3";\n',
    '.env': 'MODEL=grok-3\n',
    '.env.example': 'MODEL=grok-3\n',
  });
  const res = scan(dir);
  assert.deepEqual(res.findings.map((f) => f.file).sort(), ['.env.example', 'app.py']);
  assert.equal(res.testFilesSkipped, 2);
  assert.equal(scan(dir, { includeTests: true }).findings.length, 4);
});
