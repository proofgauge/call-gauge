import fs from 'node:fs';
import path from 'node:path';

const header = {
  json: '{\n  "schemaVersion": 1,\n  "tool": "call-gauge",\n  "version": ',
  md: '# call-gauge report\n\n**',
  sarif: '{\n  "$schema": "https://json.schemastore.org/sarif-2.1.0.json",\n  "version": "2.1.0",\n  "runs": [\n    {\n      "tool": {\n        "driver": {\n          "name": "call-gauge",',
};

function isPreviousReport(file, kind) {
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(256);
    const size = fs.readSync(fd, buffer, 0, buffer.length, 0);
    return buffer.toString('utf8', 0, size).startsWith(header[kind]);
  } finally {
    fs.closeSync(fd);
  }
}

const key = file => process.platform === 'linux' ? file : file.toLowerCase();

// Do not feed an earlier report back into a folder scan. An explicitly
// requested single-file scan is always read and protected from replacement.
export function skipOldReports(options) {
  const outputs = new Map();
  for (const kind of Object.keys(header)) {
    const file = options[kind];
    if (file && file !== '-') outputs.set(key(path.resolve(file)), kind);
  }
  return (file, text) => {
    const kind = outputs.get(key(file));
    return kind && text.startsWith(header[kind]);
  };
}

class OutputError extends Error {}

/** Stage all reports before changing a destination. New files use exclusive
 * creation even when another process creates the target after preparation. */
export function saveReports(files, { input, exclusive = false } = {}) {
  if (!files.length) return;
  const stages = [];
  const prepared = [];
  const names = new Set();
  let saved = 0;
  let recovery = false;
  try {
    const source = input && fs.statSync(input);
    for (const [name, body, kind] of files) {
      const file = path.resolve(name);
      const dir = path.dirname(file);
      fs.mkdirSync(dir, { recursive: true });
      const id = key(path.join(fs.realpathSync(dir), path.basename(file)));
      if (names.has(id)) throw new OutputError('Choose a distinct file for each report');
      names.add(id);
      const prev = fs.lstatSync(file, { throwIfNoEntry: false });
      if (prev && (exclusive || !prev.isFile() || (source && prev.dev === source.dev && prev.ino === source.ino)
        || !isPreviousReport(file, kind))) {
        throw new OutputError('Choose a new report path. An input, link or unrelated file cannot be replaced');
      }
      const stage = fs.mkdtempSync(path.join(dir, '.call-gauge-'));
      stages.push(stage);
      const next = path.join(stage, 'next');
      const backup = prev && path.join(stage, 'previous');
      if (backup) fs.copyFileSync(file, backup);
      fs.writeFileSync(next, body, { flag: 'wx', mode: prev ? prev.mode & 0o777 : 0o600 });
      prepared.push({ file, next, backup });
    }
    for (const { file, next, backup } of prepared) {
      if (backup) fs.renameSync(next, file);
      else fs.copyFileSync(next, file, fs.constants.COPYFILE_EXCL);
      saved++;
    }
  } catch (error) {
    for (const { file, backup } of prepared.slice(0, saved).reverse()) {
      try {
        if (backup) fs.renameSync(backup, file);
        else fs.unlinkSync(file);
      } catch { recovery = true; }
    }
    if (recovery) throw new OutputError('Recovery failed. Keep the .call-gauge- folders next to the reports for manual recovery');
    if (error instanceof OutputError) throw error;
    throw new OutputError('Cannot save reports. Check the output folders and available space');
  } finally {
    if (!recovery) {
      for (const dir of stages) {
        try { fs.rmSync(dir, { recursive: true, force: true }); }
        catch { throw new OutputError('Check the reports and remove any leftover .call-gauge- folders'); }
      }
    }
  }
}
