import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { run, tmpProject, fakeKey, ROOT } from './helpers.mjs';
import { applyLive, fetchModelIds } from '../src/live.mjs';
import { scan } from '../src/scan.mjs';

test('--demo finds the planted problems and exits 0', () => {
  const r = run(['--demo']);
  assert.equal(r.code, 0);
  for (const id of ['CG001', 'CG002', 'CG010', 'CG020', 'CG021', 'CG022', 'CG023', 'CG030', 'CG040']) assert.match(r.out, new RegExp('\\[' + id + '\\]'));
  assert.match(r.out, /FAIL 6 {2}WARN 6 {2}INFO 4/);
  assert.match(r.out, /Disclaimer:/);
});

test('clean fixture passes with exit 0', () => {
  const r = run([path.join('fixtures', 'clean')]);
  assert.equal(r.code, 0);
  assert.match(r.out, /PASS - /);
});

test('--fail-on levels set the exit code', () => {
  const dir = tmpProject({ 'a.py': 'm = "grok-3"\n' });
  assert.equal(run([dir]).code, 0);
  assert.equal(run([dir, '--fail-on', 'warn']).code, 1);
  const bad = tmpProject({ 'a.yaml': 'model: grok-build-0.1\n' });
  assert.equal(run([bad]).code, 1);
  assert.equal(run([bad, '--fail-on', 'none']).code, 0);
});

test('--json - prints valid JSON on stdout and the text on stderr', () => {
  const r = run(['--demo', '--json', '-']);
  const j = JSON.parse(r.out);
  assert.equal(j.schemaVersion, 1);
  assert.equal(j.verdict, 'FAIL');
  assert.equal(j.root, undefined);
  assert.match(r.err, /call-gauge 0\.1\.0/);
});

test('--md and --sarif save files', () => {
  const dir = tmpProject({ 'a.py': 'm = "grok-3"\n' });
  const md = path.join(dir, 'out', 'r.md');
  const sarif = path.join(dir, 'out', 'r.sarif');
  const r = run([dir, '--md', md, '--sarif', sarif]);
  assert.equal(r.code, 0);
  assert.match(readFileSync(md, 'utf8'), /\| WARN \| \[CG002\]/);
  const s = JSON.parse(readFileSync(sarif, 'utf8'));
  assert.equal(s.version, '2.1.0');
  assert.equal(s.runs[0].results[0].ruleId, 'CG002');
  assert.equal(s.runs[0].results[0].locations[0].physicalLocation.region.startLine, 1);
});

test('GitHub annotations are printed in Actions and never contain the key', () => {
  const k = fakeKey();
  const dir = tmpProject({ 'src/a.py': 'KEY = "' + k + '"\n' });
  const r = run([dir], { env: { GITHUB_ACTIONS: 'true', GITHUB_WORKSPACE: path.dirname(dir) } });
  assert.equal(r.code, 1);
  assert.match(r.out, /::error file=[^,]+\/src\/a\.py,line=1,title=call-gauge CG050/);
  assert.ok(!r.out.includes(k.slice(6)) && !r.err.includes(k.slice(6)));
  const j = run([dir, '--json', '-'], { env: { GITHUB_ACTIONS: 'true', GITHUB_WORKSPACE: path.dirname(dir) } });
  assert.equal(JSON.parse(j.out).verdict, 'FAIL');
  assert.ok(!run([dir, '--no-annotations'], { env: { GITHUB_ACTIONS: 'true' } }).out.includes('::error'));
});

test('usage errors exit 3; --explain and --list-rules work', () => {
  assert.equal(run(['--nope']).code, 3);
  assert.equal(run(['does-not-exist-folder']).code, 3);
  assert.equal(run(['--fail-on', 'maybe']).code, 3);
  const e = run(['--explain', 'cg030']);
  assert.equal(e.code, 0);
  assert.match(e.out, /max_turns/);
  assert.match(run(['--list-rules']).out, /CG060/);
  assert.match(run(['--help']).out, /Exit codes/);
});

test('--live without a key fails clearly with exit 2 and still prints the offline report', () => {
  const dir = tmpProject({ 'a.py': 'm = "grok-4.7"\n' });
  const r = run([dir, '--live']);
  assert.equal(r.code, 2);
  assert.match(r.out, /Live check failed: No API key/);
  assert.match(r.out, /PASS - /);
});

test('live check (mocked): lists IDs and aliases, adds CG060 only for unknown IDs, sends the key only in the header', async () => {
  let seen;
  const fake = async (url, init) => { seen = { url, init }; return { ok: true, status: 200, json: async () => ({ data: [{ id: 'grok-4.7', aliases: ['grok-4.7-latest'] }, { id: 'grok-4.3' }] }) }; };
  const ids = await fetchModelIds('secret-test-key', fake);
  assert.equal(seen.url, 'https://api.x.ai/v1/models');
  assert.equal(seen.init.headers.Authorization, 'Bearer secret-test-key');
  assert.ok(ids.has('grok-4.7-latest'));
  const dir = tmpProject({ 'a.py': 'a = "grok-4.7"\nb = "grok-4.7-latest"\nc = "grok-4.99-preview"\nd = "grok-3"\n' });
  const res = scan(dir);
  assert.equal(applyLive(res, ids), 1);
  const live = res.findings.filter((f) => f.rule === 'CG060');
  assert.deepEqual(live.map((f) => f.model), ['grok-4.99-preview']);
  await assert.rejects(fetchModelIds('k', async () => ({ ok: false, status: 401 })), /HTTP 401/);
});

test('guided mode: demo, explanation, then quit', () => {
  const r = run(['-i'], { input: '3\n1\nn\nq\n' });
  assert.equal(r.code, 0);
  assert.match(r.out, /FAIL {2}The call will not work/);
  assert.match(r.out, /\[CG010\]/);
  assert.match(r.out, /Bye\./);
});

test('guided mode: check a folder and save the Markdown report', () => {
  const dir = tmpProject({ 'a.py': 'm = "grok-3"\n' });
  const r = run(['-i'], { input: '2\n' + dir + '\ny\nq\n', cwd: dir });
  assert.equal(r.code, 0);
  assert.ok(existsSync(path.join(dir, 'call-gauge-report.md')));
});

test('README files carry exactly one disclaimer section that matches the tool', async () => {
  const { DISCLAIMER } = await import('../src/disclaimer.mjs');
  const en = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.equal((en.match(/^## Disclaimer$/gm) || []).length, 1);
  assert.ok(en.includes(DISCLAIMER.replace(/^Disclaimer: /, '')));
  const ja = readFileSync(path.join(ROOT, 'README.ja.md'), 'utf8');
  assert.equal((ja.match(/^## 免責$/gm) || []).length, 1);
});

test('the npm bin entry (src/bin.mjs) runs the CLI', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'src', 'bin.mjs'), '--version'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^0\.1\.0/);
});
