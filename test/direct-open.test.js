import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('index has resolvable assets when opened directly from Finder', () => {
  const html = readFileSync(resolve(projectRoot, 'index.html'), 'utf8');
  assert.match(html, /href="\.\/src\/styles\.css"/);
  assert.match(html, /standalone\.src = '\.\/standalone\/foldscape\.js'/);
  assert.ok(existsSync(resolve(projectRoot, 'src/styles.css')));
  assert.ok(existsSync(resolve(projectRoot, 'standalone/foldscape.js')));
});

test('standalone bundle only starts for file protocol', () => {
  const bundle = readFileSync(resolve(projectRoot, 'standalone/foldscape.js'), 'utf8');
  assert.match(bundle.slice(0, 100), /location\.protocol.*file:/);
});
