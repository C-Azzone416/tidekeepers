// Change one operator at a time in a throwaway copy and see whether the tests notice.
// node tools/mutate.mjs [--jobs 4] [--list] [target ...]   Targets default to all below.
// A surviving mutant is either a missing test or a change that makes no difference.
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const targets = {
  traversal: ['src/traversal.ts', ['traversal', 'traversal-rules', 'follow-camera']],
  session: ['src/feedback/session.ts', ['feedback', 'feedback-rules']],
  'follow-camera': ['src/follow-camera.ts', ['follow-camera']],
  'keyboard-action': ['src/keyboard-action.ts', ['keyboard-action', 'control-rules']],
  'choice-navigation': ['src/choice-navigation.ts', ['choice-navigation', 'control-rules']],
  'look-input': ['src/look-input.ts', ['look-input', 'look-settings', 'orbit-pose']],
  'orbit-pose': ['src/orbit-pose.ts', ['orbit-pose', 'control-rules']],
  'camera-visibility': ['src/camera-visibility.ts', ['camera-visibility', 'control-rules']],
  'traversal-button': ['src/traversal-button.ts', ['traversal-button', 'control-rules']],
  'traversal-input': ['src/traversal-input.ts', ['traversal', 'traversal-rules']],
  terrain: ['src/terrain.ts', ['movement', 'follow-camera']],
};
const swaps = [
  [/ < /g, ' <= '], [/ > /g, ' >= '], [/ <= /g, ' < '], [/ >= /g, ' > '],
  [/ \+ /g, ' - '], [/ - /g, ' + '], [/ \* /g, ' / '], [/ \/ /g, ' * '],
  [/ && /g, ' || '], [/ \|\| /g, ' && '], [/ \?\? /g, ' && '],
  [/ === /g, ' !== '], [/ !== /g, ' === '], [/Math\.min\(/g, 'Math.max('], [/Math\.max\(/g, 'Math.min('],
  [/\btrue\b/g, 'false'], [/\bfalse\b/g, 'true'], [/\bif \(!/g, 'if ('], [/\bcontinue;/g, ';'], [/\breturn;/g, ';'],
  [/\+\+/g, '--'], [/\bevery\(/g, 'some('], [/\bsome\(/g, 'every('],
];

const args = process.argv.slice(2);
const take = (flag) => { const at = args.indexOf(flag); return at < 0 ? undefined : args.splice(at, flag === '--list' ? 1 : 2).at(-1); };
const listOnly = take('--list') !== undefined;
const jobs = Number(take('--jobs') ?? 4);
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();

const mutants = [];
for (const name of args.length ? args : Object.keys(targets)) {
  const [file, tests] = targets[name];
  const source = readFileSync(join(root, file), 'utf8');
  for (const [pattern, replacement] of swaps) {
    for (const match of source.matchAll(pattern)) {
      const line = source.slice(0, match.index).split('\n').length;
      const text = source.split('\n')[line - 1].trim();
      if (/^(\/\/|\*|\/\*|import|type|export type)/.test(text)) continue;
      const code = source.slice(0, match.index) + replacement + source.slice(match.index + match[0].length);
      mutants.push({ name, file, tests, line, text, change: `${match[0].trim()} -> ${replacement.trim()}`, code });
    }
  }
}
if (listOnly) {
  for (const { file, line, change, text } of mutants) console.log(`${file}:${line}  ${change}  | ${text}`);
  console.log(`${mutants.length} mutants`);
  process.exit();
}

function runTest(cwd, test, limit) {
  return new Promise((done) => {
    const child = spawn(process.execPath, ['--test', '--test-isolation=none', `tests/${test}.test.ts`], { cwd, stdio: 'ignore' });
    const timer = setTimeout(() => child.kill('SIGKILL'), limit);
    child.on('close', (status, signal) => { clearTimeout(timer); done(signal ? 'timeout' : status ? 'killed' : 'survived'); });
  });
}
// Stop at the first file that notices. A mutant that loops forever times out.
const limits = {};
async function outcome(cwd, tests) {
  for (const test of tests) {
    const result = await runTest(cwd, test, limits[test]);
    if (result !== 'survived') return result;
  }
  return 'survived';
}

const scratch = mkdtempSync(join(tmpdir(), 'tidekeepers-mutants-'));
const survivors = [];
const totals = {};
let next = 0;
async function worker(id) {
  const copy = join(scratch, String(id));
  for (const path of ['src', 'tests', 'package.json', 'vite.config.ts']) cpSync(join(root, path), join(copy, path), { recursive: true });
  symlinkSync(resolve(root, 'node_modules'), join(copy, 'node_modules'));
  while (next < mutants.length) {
    const mutant = mutants[next++];
    const path = join(copy, mutant.file);
    const original = readFileSync(path, 'utf8');
    writeFileSync(path, mutant.code);
    const result = await outcome(copy, mutant.tests);
    writeFileSync(path, original);
    const total = totals[mutant.name] ??= { killed: 0, timeout: 0, survived: 0 };
    total[result]++;
    if (result === 'survived') survivors.push(mutant);
  }
}
try {
  for (const test of new Set(mutants.flatMap((mutant) => mutant.tests))) {
    const start = performance.now();
    if (await runTest(root, test, 60_000) !== 'survived') throw new Error(`Unchanged ${test} tests must pass first`);
    limits[test] = Math.max(5000, (performance.now() - start) * 10);
  }
  await Promise.all(Array.from({ length: jobs }, (_, id) => worker(id)));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
survivors.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
for (const { file, line, change, text } of survivors) console.log(`SURVIVED ${file}:${line}  ${change}  | ${text}`);
console.table(totals);
