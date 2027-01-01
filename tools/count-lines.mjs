// Count production code at a commit: node tools/count-lines.mjs [ref]
// Production is the app entry, its config and src/, without vendored code or docs.
// A code line is neither blank nor only a comment. Characters ignore whitespace,
// so joining lines changes the line count but not the character count.
import { execFileSync } from 'node:child_process';

const ref = process.argv[2] ?? 'HEAD';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const root = git('rev-parse', '--show-toplevel').trim();
const files = git('-C', root, 'ls-tree', '-r', '--name-only', ref).trim().split('\n').filter((path) =>
  (path.startsWith('src/') || path === 'index.html' || path === 'vite.config.ts')
  && !path.includes('/vendor/') && /\.(ts|mjs|js|css|html)$/.test(path));

const total = { lines: 0, code: 0, characters: 0 };
for (const path of files) {
  const lines = git('-C', root, 'show', `${ref}:${path}`).replace(/\n$/, '').split('\n');
  let inComment = false;
  const code = lines.filter((line) => {
    const text = line.trim();
    if (inComment) {
      if (text.includes('*/')) inComment = false;
      return false;
    }
    if (text.startsWith('/*')) {
      inComment = !text.includes('*/');
      return false;
    }
    return text !== '' && !text.startsWith('//');
  });
  const characters = code.join('').replace(/\s/g, '').length;
  total.lines += lines.length;
  total.code += code.length;
  total.characters += characters;
  console.log(`${String(code.length).padStart(5)} ${String(lines.length).padStart(5)} ${String(characters).padStart(7)}  ${path}`);
}
console.log(`${String(total.code).padStart(5)} ${String(total.lines).padStart(5)} ${String(total.characters).padStart(7)}  TOTAL code lines, all lines, characters at ${git('rev-parse', '--short', ref).trim()}`);
