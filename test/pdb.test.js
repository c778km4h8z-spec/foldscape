import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { backboneChains, inferCovalentBonds, parsePdb } from '../src/structure/pdb.js';

const ubiquitin = parsePdb(readFileSync(new URL('../data/1UBI.pdb', import.meta.url), 'utf8'));
const enolase = parsePdb(readFileSync(new URL('../data/3ENL.pdb', import.meta.url), 'utf8'));

test('parses the full local Ubiquitin structure and PDB secondary structure records', () => {
  assert.equal(ubiquitin.pdbId, '1UBI');
  assert.equal(ubiquitin.residues.length, 76);
  assert.equal(ubiquitin.sequence.length, 76);
  assert.equal(ubiquitin.atoms.length, 602);
  assert.deepEqual(ubiquitin.chains, ['A']);
  assert.equal(ubiquitin.residues.find(({ resSeq }) => resSeq === 23).secondary, 'H');
  assert.equal(ubiquitin.residues.find(({ resSeq }) => resSeq === 10).secondary, 'E');
  assert.equal(ubiquitin.residues.find(({ resSeq }) => resSeq === 20).secondary, 'C');
});

test('parses Enolase backbone atoms without joining separate chains or coordinate gaps', () => {
  assert.equal(enolase.pdbId, '3ENL');
  assert.equal(enolase.residues.length, 436);
  assert.equal(enolase.atoms.length, 3289);
  assert.equal(enolase.residues.every(({ n, ca, c, o }) => n && ca && c && o), true);
  assert.equal(backboneChains(enolase).length, 1);
});

test('infers plausible local covalent bonds without an all-pairs scan', () => {
  const ubiquitinBonds = inferCovalentBonds(ubiquitin.atoms);
  const enolaseBonds = inferCovalentBonds(enolase.atoms);
  assert.ok(ubiquitinBonds.length > 550);
  assert.ok(enolaseBonds.length > 3000);
  assert.ok(enolaseBonds.length < 5000);
});
