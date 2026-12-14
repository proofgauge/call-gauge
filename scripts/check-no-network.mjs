// Static check: only src/live.mjs (the opt-in --live check) may use the network.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const ALLOWED = new Set(['live.mjs']);
const banned = [
  /from\s+['"](node:)?(http|https|http2|net|tls|dgram|dns|child_process|worker_threads|inspector)['"]/,
  /import\(\s*['"](node:)?(http|https|http2|net|tls|dgram|dns|child_process)['"]\s*\)/,
  /require\(\s*['"](node:)?(http|https|http2|net|tls|dgram|dns|child_process)['"]\s*\)/,
  /\bfetch\s*\(/, /\bfetchImpl\b/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /\bEventSource\b/,
];
const files = readdirSync(root).filter((f) => f.endsWith('.mjs'));
const bad = [];
for (const f of files) {
  if (ALLOWED.has(f)) continue;
  readFileSync(path.join(root, f), 'utf8').split(/\r?\n/).forEach((line, i) => { for (const re of banned) if (re.test(line)) bad.push(f + ':' + (i + 1) + ': ' + line.trim()); });
}
const live = readFileSync(path.join(root, 'live.mjs'), 'utf8');
const urls = [...live.matchAll(/https?:\/\/[^\s'"]+/g)].map((m) => m[0]);
for (const u of urls) if (!u.startsWith('https://api.x.ai/')) bad.push('live.mjs: unexpected URL ' + u);
if (bad.length) { console.error('Network use is only allowed in src/live.mjs (to api.x.ai):\n' + bad.join('\n')); process.exit(1); }
console.log('check-no-network: OK (' + (files.length - 1) + ' files without network code; live.mjs talks only to api.x.ai)');
