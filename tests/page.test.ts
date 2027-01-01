import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('Given the page before its script runs, When it is read, Then the title, help and labelled controls are there', () => {
  assert.match(page, /<h1>Tidekeepers<\/h1>/);
  assert.match(page, /WASD or arrows to move · Space to jump or climb/);
  assert.match(page, /role="group" aria-label="Hold to move"/);
  for (const direction of ['north', 'west', 'south', 'east']) {
    assert.match(page, new RegExp(`data-direction="${direction}" aria-label="Move ${direction}"`));
  }
  assert.match(page, /<button type="button" data-traverse>Jump \/ climb<\/button>/);
  assert.match(page, /<p class="message" role="status" hidden><\/p>/);
  assert.match(page, /<div class="viewport"><\/div>/);
});
