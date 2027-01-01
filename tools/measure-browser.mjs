// Compare two production builds in headless Chrome. Uses only Node and the installed browser.
// node tools/measure-browser.mjs <old dist> <new dist> [--runs 15] [--port 5181]
// Serves on 127.0.0.1 only, with a throwaway profile. Close other heavy programs first.
// On success, failure, Ctrl+C or the time limit it stops its own Chrome and deletes that profile.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';

const args = process.argv.slice(2);
function option(flag, fallback, min, max) {
  const at = args.indexOf(flag);
  const value = at < 0 ? fallback : Number(args.splice(at, 2)[1]);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${flag} must be from ${min} to ${max}`);
  return value;
}
const runs = option('--runs', 15, 1, 100);
const port = option('--port', 5181, 5176, 65535);
if (args.length !== 2) throw new Error('Give the old and new build folders');
const builds = { old: resolve(args[0]), new: resolve(args[1]) };
for (const folder of Object.values(builds)) {
  if (!existsSync(join(folder, 'index.html'))) throw new Error(`No index.html in ${folder}`);
}
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(chrome)) throw new Error('Chrome was not found. Set CHROME to its path');
const timeLimit = 60_000 + runs * 10_000;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const median = (values) => values.toSorted((a, b) => a - b)[values.length >> 1];
const problems = [];

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
let folder = builds.old;
const server = createServer(async (request, response) => {
  try {
    const { pathname } = new URL(request.url, 'http://127.0.0.1');
    const path = resolve(folder, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!path.startsWith(folder + sep)) throw new Error('Outside the build');
    const body = await readFile(path);
    response.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});

// The one running Chrome and its profile. Only these are ever stopped or deleted.
let browser;
let profile;
let stopping = false;
const running = (child) => child?.pid !== undefined && child.exitCode === null && child.signalCode === null;

async function closeBrowser() {
  const child = browser;
  if (running(child)) {
    const exited = new Promise((done) => child.once('exit', done));
    child.kill('SIGTERM');
    await Promise.race([exited, wait(3000)]);
    if (running(child)) {
      child.kill('SIGKILL');
      await Promise.race([exited, wait(3000)]);
    }
  }
  if (running(child)) throw new Error(`Chrome process ${child.pid} did not stop`);
  browser = undefined;
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  profile = undefined;
}
// Last resort for an unexpected crash of this script. Nothing here can wait.
process.on('exit', () => {
  if (running(browser)) browser.kill('SIGKILL');
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// Count draws and note the first frame that starts after one, before any page script runs.
const probe = `{
  const draw = WebGL2RenderingContext.prototype.drawElements;
  window.__draws = 0;
  WebGL2RenderingContext.prototype.drawElements = function (...args) {
    draw.apply(this, args);
    window.__draws++;
    if (window.__first === undefined) { window.__first = null; requestAnimationFrame(() => { window.__first = performance.now(); }); }
  };
}`;

async function findPage(child) {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 300; i++) {
    if (!running(child)) throw new Error('Chrome closed while starting');
    // Chrome creates this file before filling it, so wait for the whole first line.
    const debugPort = existsSync(portFile) && readFileSync(portFile, 'utf8').match(/^(\d+)\n/)?.[1];
    if (debugPort) {
      const pages = await (await fetch(`http://127.0.0.1:${debugPort}/json`, { signal: AbortSignal.timeout(5000) })).json();
      const page = pages.find(({ type }) => type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    }
    await wait(100);
  }
  throw new Error('Chrome did not start in time');
}

async function launch() {
  if (stopping) throw new Error('Stopping');
  profile = mkdtempSync(join(tmpdir(), 'tidekeepers-chrome-'));
  const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--disable-extensions', '--use-mock-keychain', '--disable-features=BackForwardCache',
    '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
  browser = child;
  const failed = new Promise((_, fail) => child.once('error', fail));
  const socket = new WebSocket(await Promise.race([findPage(child), failed]));

  const pending = new Map();
  let id = 0;
  let closed = false;
  function disconnect() {
    closed = true;
    for (const { fail } of pending.values()) fail(new Error('Lost the connection to Chrome'));
    pending.clear();
  }
  await new Promise((done, fail) => {
    socket.addEventListener('open', done, { once: true });
    for (const type of ['error', 'close']) {
      socket.addEventListener(type, () => { disconnect(); fail(new Error('Could not connect to Chrome')); });
    }
  });
  socket.addEventListener('message', ({ data }) => {
    const { id: reply, method, params, result, error } = JSON.parse(data);
    if (method === 'Runtime.exceptionThrown') problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    // The game reports a failed start through console.error.
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
      problems.push(params.args.map(({ description, value }) => description ?? value).join(' '));
    }
    const call = pending.get(reply);
    if (!call) return;
    pending.delete(reply);
    if (error) call.fail(new Error(error.message)); else call.done(result);
  });
  const send = (method, params = {}) => new Promise((done, fail) => {
    if (closed) { fail(new Error('Lost the connection to Chrome')); return; }
    pending.set(++id, { done, fail });
    socket.send(JSON.stringify({ id, method, params }));
  });
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  for (const domain of ['Page', 'Runtime', 'Performance', 'HeapProfiler']) await send(`${domain}.enable`);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: probe });

  let load = 0;
  // Each load has its own address, and one evaluation reads the address and both times together.
  async function open(name) {
    folder = builds[name];
    const url = `http://127.0.0.1:${port}/?build=${name}&load=${++load}`;
    const { errorText } = await send('Page.navigate', { url });
    if (errorText) throw new Error(`${name}: ${errorText}`);
    for (const limit = performance.now() + 20_000; performance.now() < limit;) {
      const times = await evaluate(`location.href === ${JSON.stringify(url)} && window.__first > 0
        ? { paint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime, scene: window.__first } : null`);
      if (times?.paint) return times;
      await wait(25);
    }
    throw new Error(`${name}: the scene did not draw. ${problems.join('; ')}`);
  }
  return { send, evaluate, open };
}

async function measureLoads(results) {
  const { send, open } = await launch();
  // Alternate builds so a change in machine load affects both. CPU is slowed
  // four times to lift the differences above timer noise. Run -1 is a warm-up.
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  for (let run = -1; run < runs; run++) {
    for (const name of run % 2 ? ['old', 'new'] : ['new', 'old']) {
      const { paint, scene } = await open(name);
      if (run < 0) continue;
      results[name].paint.push(paint);
      results[name].scene.push(scene);
    }
  }
  await closeBrowser();
}

// Ten seconds of walking and jumping around the tall rock, in a Chrome that has loaded nothing else.
async function measureScene(name, result) {
  const { send, evaluate, open } = await launch();
  const heap = async () => (await send('Performance.getMetrics')).metrics.find((metric) => metric.name === 'JSHeapUsedSize').value;
  const key = (type, code) => send('Input.dispatchKeyEvent', { type, code, key: code === 'Space' ? ' ' : code.at(-1).toLowerCase() });
  await open(name);
  await wait(500);
  const idleStart = await evaluate('window.__draws');
  await wait(3000);
  const walkStart = await evaluate('window.__draws');
  result.idleDraws = walkStart - idleStart;
  await send('HeapProfiler.collectGarbage');
  result.highestHeap = 0;
  for (const code of ['KeyW', 'KeyA', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyW', 'KeyD', 'KeyS', 'KeyA']) {
    await key('keyDown', code);
    await key('keyDown', 'Space');
    await key('keyUp', 'Space');
    for (let sample = 0; sample < 10; sample++) {
      await wait(100);
      result.highestHeap = Math.max(result.highestHeap, await heap());
    }
    await key('keyUp', code);
  }
  result.walkDraws = await evaluate('window.__draws') - walkStart;
  await send('HeapProfiler.collectGarbage');
  result.settledHeap = await heap();
  await closeBrowser();
}

async function measure() {
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  const results = { old: { paint: [], scene: [] }, new: { paint: [], scene: [] } };
  await measureLoads(results);
  for (const name of ['old', 'new']) await measureScene(name, results[name]);

  const row = ({ paint, scene, idleDraws, walkDraws, highestHeap, settledHeap }) => ({
    'first paint ms (CPU 4x slower)': Math.round(median(paint)),
    'frame after first draw ms (CPU 4x slower)': Math.round(median(scene)),
    'draw calls, 3 s still': idleDraws, 'draw calls, 10 s walk': walkDraws,
    'highest sampled heap MB': +(highestHeap / 1e6).toFixed(2), 'settled heap MB': +(settledHeap / 1e6).toFixed(2),
  });
  console.table({ old: row(results.old), new: row(results.new) });
  for (const name of ['old', 'new']) {
    console.log(`${name} first paint`, results[name].paint.map(Math.round).join(' '));
    console.log(`${name} first frame`, results[name].scene.map(Math.round).join(' '));
  }
  if (problems.length) throw new Error(`Page errors: ${problems.join('; ')}`);
}

const interrupted = new Promise((_, fail) => {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => fail(new Error(`Stopped by ${signal}`)));
  setTimeout(() => fail(new Error('Stopped at the time limit')), timeLimit).unref();
});
let status = 0;
try {
  await Promise.race([measure(), interrupted]);
} catch (error) {
  console.error(error.message);
  status = 1;
}
stopping = true;
try {
  await closeBrowser();
} catch (error) {
  console.error(error.message);
  status = 1;
}
server.closeAllConnections();
server.close();
process.exit(status);
