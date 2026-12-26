// Guided mode: plain questions and answers for people who do not use the command line often.
import readline from 'node:readline';
import { saveReports } from './outputs.mjs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { scan } from './scan.mjs';
import { renderText, renderMarkdown } from './report.mjs';
import { DEMO_DIR } from './cli.mjs';
import { DISCLAIMER } from './disclaimer.mjs';

const MEANING = [
  'FAIL  The call will not work as written (for example HTTP 400 or 410), or an API key is written in the code. Fix these first.',
  'WARN  The call works, but not the way the code says: a retired model name is answered by another model at another price,',
  '      or server-side search tools can loop with no cap on cost.',
  'INFO  Worth knowing, nothing is broken (for example: Chat Completions is deprecated, a setting is ignored).',
  'PASS  call-gauge found nothing. That is not a guarantee: it reads text and can miss things.',
].join('\n');

export async function guided(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const say = (s) => output.write(s + '\n');
  const ask = async (q) => { output.write(q); const n = await lines.next(); return n.done ? null : n.value.trim(); };
  say('call-gauge guided mode. Nothing is sent anywhere; your files are only read.');
  for (;;) {
    say('');
    say('What would you like to do?');
    say('  1  Try the demo (a small sample project with old Grok code)');
    say('  2  Check a folder on this computer');
    say('  3  What do FAIL / WARN / INFO mean?');
    say('  q  Quit');
    const c = await ask('Type 1, 2, 3 or q and press Enter: ');
    if (c === null || /^q/i.test(c)) { say('Bye.'); rl.close(); return 0; }
    if (c === '3') { say(''); say(MEANING); continue; }
    let root;
    if (c === '1') root = DEMO_DIR;
    else if (c === '2') {
      const a = await ask('Folder to check (drag it here, or press Enter for the current folder): ');
      if (a === null) { rl.close(); return 0; }
      root = a.trim().replace(/^["']|["']$/g, '').replace(process.platform === 'win32' ? /(?!)/ : /\\ /g, ' ') || '.';
      if (!existsSync(root)) { say('Not found: ' + root); continue; }
    } else { say('Please type 1, 2, 3 or q.'); continue; }
    const res = scan(root);
    say('');
    output.write(renderText(res, { quiet: true, displayRoot: c === '1' ? 'bundled demo' : path.resolve(root) }).replace(DISCLAIMER + '\n', ''));
    const s = await ask('Save this as a Markdown file (call-gauge-report.md here)? y/N: ');
    if (s && /^y/i.test(s)) {
      const file = 'call-gauge-report.md';
      try { saveReports([[file, renderMarkdown(res), 'md']], { input: root }); say('Saved ' + path.resolve(file)); }
      catch (e) { say(e.message); rl.close(); return 3; }
    }
    say(DISCLAIMER);
  }
}
