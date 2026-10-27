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

test('shared server and file entry labels every folding schematic outside tooltips', () => {
  const html = readFileSync(resolve(projectRoot, 'index.html'), 'utf8');
  const label = '示意动画，并非真实折叠过程 · Illustrative only — not the real folding pathway';
  for (const card of ['stages', 'structure', 'funnel', 'timeline', 'sequence']) {
    const section = html.match(new RegExp(`<section class="card ${card}-card"[^>]*>([\\s\\S]*?)</section>`));
    assert.ok(section, `${card} card exists`);
    const note = section[1].match(/<p class="illustration-note[^"]*">([^<]+)<\/p>/);
    assert.ok(note, `${card} has a persistent text label`);
    assert.equal(note[1], card === 'sequence'
      ? '局部折叠程度仅为示意，非真实折叠路径 · Local foldedness is illustrative, not the real folding pathway'
      : label);
  }
  const bundle = readFileSync(resolve(projectRoot, 'standalone/foldscape.js'), 'utf8');
  assert.ok(bundle.includes('% folded (illustrative /'), 'standalone residue progress is labelled too');
});

test('the captured desktop pet is not part of the Foldscape interface', () => {
  const html = readFileSync(resolve(projectRoot, 'index.html'), 'utf8');
  const css = readFileSync(resolve(projectRoot, 'src/styles.css'), 'utf8');
  assert.doesNotMatch(html, /pixel-mascot/i);
  assert.doesNotMatch(css, /pixel-mascot/i);
});

test('the central viewer has no SVG protein fallback or fake structure', () => {
  const html = readFileSync(resolve(projectRoot, 'index.html'), 'utf8');
  const css = readFileSync(resolve(projectRoot, 'src/styles.css'), 'utf8');
  assert.doesNotMatch(html, /protein-placeholder/i);
  assert.doesNotMatch(css, /protein-placeholder/i);
  assert.match(html, /id="structureError"/);
});
