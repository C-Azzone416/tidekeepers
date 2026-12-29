import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveConfig } from 'vite';

test('dev and preview servers bind only to loopback', async () => {
  const dev = await resolveConfig({}, 'serve');
  assert.equal(dev.server.host, '127.0.0.1');
  assert.equal(dev.server.strictPort, true);

  const preview = await resolveConfig({}, 'serve', 'production', 'production', true);
  assert.equal(preview.preview.host, '127.0.0.1');
  assert.equal(preview.preview.strictPort, true);
});
