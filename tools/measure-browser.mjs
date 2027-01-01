// Compare two production builds in headless Chrome. Uses only Node and the installed browser.
// node tools/measure-browser.mjs <old dist> <new dist> [--runs 15] [--port 5181]
// Serves on 127.0.0.1 only, with a throwaway profile. Close other heavy programs first.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const args = process.argv.slice(2);
const option = (flag, fallback) => { const at = args.indexOf(flag); return at < 0 ? fallback : Number(args.splice(at, 2)[1]); };
const runs = option('--runs', 15);
const port = option('--port', 5181);
if (port <= 5175) throw new Error('Use a port above 5175');
const builds = { old: args[0], new: args[1] };
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const median = (values) => values.toSorted((a, b) => a - b)[values.length >> 1];

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
let folder = builds.old;
const server = createServer((request, response) => {
  const path = join(folder, normalize(new URL(request.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!existsSync(path)) { response.writeHead(404).end(); return; }
  response.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(path).pipe(response);
});
await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));

const profile = mkdtempSync(join(tmpdir(), 'tidekeepers-chrome-'));
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });

// Count draws and record when the first one finishes, before any page script runs.
const probe = `{
  const draw = WebGL2RenderingContext.prototype.drawElements;
  window.__draws = 0;
  WebGL2RenderingContext.prototype.drawElements = function (...args) {
    draw.apply(this, args);
    window.__draws++;
    if (window.__first === undefined) { window.__first = null; requestAnimationFrame(() => { window.__first = performance.now(); }); }
  };
}`;

async function connect() {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await wait(100);
  const debugPort = readFileSync(portFile, 'utf8').split('\n')[0];
  const pages = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
  const socket = new WebSocket(pages.find((page) => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done, { once: true }));
  const pending = new Map();
  const problems = [];
  let id = 0;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') problems.push(message.params.exceptionDetails.text);
    if (!pending.has(message.id)) return;
    const { done, fail } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) fail(new Error(message.error.message)); else done(message.result);
  });
  const send = (method, params = {}) => new Promise((done, fail) => {
    pending.set(++id, { done, fail });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  return { send, evaluate, problems };
}

try {
  const { send, evaluate, problems } = await connect();
  for (const domain of ['Page', 'Runtime', 'Performance', 'HeapProfiler']) await send(`${domain}.enable`);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: probe });
  const open = async (name) => {
    folder = builds[name];
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    for (let i = 0; i < 200; i++) {
      if (await evaluate('location.port && window.__first > 0 && performance.getEntriesByName("first-contentful-paint").length')) return;
      await wait(25);
    }
    throw new Error(`${name}: the scene did not draw. ${problems.join('; ')}`);
  };
  const results = { old: { paint: [], scene: [] }, new: { paint: [], scene: [] } };

  // Alternate builds so a change in machine load affects both. CPU is slowed
  // four times to lift the differences above timer noise. Run -1 is a warm-up.
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  for (let run = -1; run < runs; run++) {
    for (const name of run % 2 ? ['old', 'new'] : ['new', 'old']) {
      await open(name);
      if (run < 0) continue;
      results[name].paint.push(await evaluate('performance.getEntriesByName("first-contentful-paint")[0].startTime'));
      results[name].scene.push(await evaluate('window.__first'));
    }
  }
  await send('Emulation.setCPUThrottlingRate', { rate: 1 });

  const key = (type, code) => send('Input.dispatchKeyEvent', { type, code, key: code === 'Space' ? ' ' : code.at(-1).toLowerCase() });
  for (const name of ['old', 'new']) {
    await open(name);
    await wait(500);
    const before = await evaluate('window.__draws');
    await wait(3000);
    results[name].idleDraws = await evaluate('window.__draws') - before;
    // Heavy scenario: ten seconds of walking and jumping around the tall rock.
    let peak = 0;
    const walkStart = await evaluate('window.__draws');
    for (const code of ['KeyW', 'KeyA', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyW', 'KeyD', 'KeyS', 'KeyA']) {
      await key('keyDown', code);
      await key('keyDown', 'Space');
      await key('keyUp', 'Space');
      await wait(1000);
      await key('keyUp', code);
      const { metrics } = await send('Performance.getMetrics');
      peak = Math.max(peak, metrics.find((metric) => metric.name === 'JSHeapUsedSize').value);
    }
    results[name].walkDraws = await evaluate('window.__draws') - walkStart;
    results[name].peakHeap = peak;
    await send('HeapProfiler.collectGarbage');
    const { metrics } = await send('Performance.getMetrics');
    results[name].settledHeap = metrics.find((metric) => metric.name === 'JSHeapUsedSize').value;
  }

  const row = ({ paint, scene, idleDraws, walkDraws, peakHeap, settledHeap }) => ({
    'first paint ms': Math.round(median(paint)), 'first scene ms': Math.round(median(scene)),
    'draw calls, 3 s idle': idleDraws, 'draw calls, 10 s walk': walkDraws,
    'peak heap MB': +(peakHeap / 1e6).toFixed(2), 'settled heap MB': +(settledHeap / 1e6).toFixed(2),
  });
  console.table({ old: row(results.old), new: row(results.new) });
  console.log('first paint samples', JSON.stringify(results.old.paint.map(Math.round)), JSON.stringify(results.new.paint.map(Math.round)));
  if (problems.length) console.log('Page errors:', problems);
} finally {
  browser.kill();
  await new Promise((done) => { if (browser.exitCode !== null || browser.signalCode) done(); else browser.once('exit', done); });
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
