import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CLI = path.join(ROOT, 'src', 'cli.mjs');

export function run(args, opts = {}) {
  const env = { ...process.env, GITHUB_ACTIONS: '', GITHUB_WORKSPACE: '', XAI_API_KEY: '', ...(opts.env || {}) };
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: opts.cwd || ROOT, input: opts.input, encoding: 'utf8', env });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

export function tmpProject(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'call-gauge-'));
  for (const [name, text] of Object.entries(files)) {
    const full = path.join(dir, name);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return dir;
}

/** A key-shaped string built at run time, so no key-like text is stored in this repository. */
export function fakeKey() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 80; i++) s += chars[(i * 7 + 3) % chars.length];
  return 'xai' + '-' + s;
}
