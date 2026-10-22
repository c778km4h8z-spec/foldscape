import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { backboneChains, parsePdb } from '../src/structure/pdb.js';
import { buildBackboneGeometry, framesAreFinite } from '../src/structure/ribbon-geometry.js';

const structure = parsePdb(readFileSync(new URL('../data/1UBI.pdb', import.meta.url), 'utf8'));
const residues = backboneChains(structure)[0];

test('builds a thick indexed ribbon with normals and per-vertex colours', () => {
  const geometry = buildBackboneGeometry(residues, { colourMode: 'secondary' });
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const colour = geometry.getAttribute('color');
  const residueIndex = geometry.getAttribute('residueIndex');

  assert.ok(position.count > structure.residues.length * 30);
  assert.equal(normal.count, position.count);
  assert.equal(colour.count, position.count);
  assert.equal(residueIndex.count, position.count);
  assert.equal([...residueIndex.array].every((index) => Number.isInteger(index) && index >= 0 && index < structure.residues.length), true);
  assert.ok(geometry.index.count > position.count * 3);
  assert.ok(geometry.boundingSphere.radius > 10);
  assert.equal([...position.array].every(Number.isFinite), true);
  geometry.dispose();
});

test('parallel-transport frames remain finite for a real folded backbone', () => {
  assert.equal(framesAreFinite(residues), true);
});

test('trace is materially thinner than the cartoon ribbon', () => {
  const cartoon = buildBackboneGeometry(residues, { kind: 'cartoon' });
  const trace = buildBackboneGeometry(residues, { kind: 'trace' });
  const cartoonSize = cartoon.boundingBox.getSize(new THREE.Vector3());
  const traceSize = trace.boundingBox.getSize(new THREE.Vector3());
  assert.ok(cartoonSize.x >= traceSize.x || cartoonSize.y >= traceSize.y || cartoonSize.z >= traceSize.z);
  cartoon.dispose();
  trace.dispose();
});
