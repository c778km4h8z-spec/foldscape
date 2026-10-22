import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { proteinDefinitions } from '../src/data/protein-definitions.js';
import { structureElements } from '../src/structure/elements.js';
import {
  backboneChains,
  inferCovalentBonds,
  isProteinResidueName,
  parsePdb,
  selectResidues,
} from '../src/structure/pdb.js';

const ubiquitin = parsePdb(readFileSync(new URL('../data/1UBI.pdb', import.meta.url), 'utf8'));
const enolase = parsePdb(readFileSync(new URL('../data/3ENL.pdb', import.meta.url), 'utf8'));

function primaryStructure(pdbId) {
  const definition = proteinDefinitions[pdbId];
  const parsed = parsePdb(
    readFileSync(new URL(`../data/${pdbId}.pdb`, import.meta.url), 'utf8'),
    {
      model: definition.model,
      chains: definition.primaryChains,
      includeProteinHetatm: true,
    },
  );
  return selectResidues(parsed, (residue) => isProteinResidueName(residue.resName));
}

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

test('all ten local PDBs resolve the configured protein chains and residue counts', () => {
  for (const [pdbId, definition] of Object.entries(proteinDefinitions)) {
    const structure = primaryStructure(pdbId);
    assert.equal(structure.residues.length, definition.expectedResolvedResidues, pdbId);
    assert.deepEqual(structure.chains, definition.primaryChains, pdbId);
    assert.equal(structure.residues.every((residue) => residue.ca), true, pdbId);
  }
});

test('MODEL selection keeps only the first 2BEG conformer and all five fibril chains', () => {
  const amyloid = primaryStructure('2BEG');
  assert.equal(amyloid.residues.length, 130);
  assert.deepEqual(amyloid.chains, ['A', 'B', 'C', 'D', 'E']);
  assert.deepEqual(
    amyloid.chains.map((chainId) => amyloid.residues.filter((residue) => residue.chainId === chainId).length),
    [26, 26, 26, 26, 26],
  );
});

test('modified amino acids are retained while water is excluded from context records', () => {
  const capsid = primaryStructure('1A8O');
  assert.equal(capsid.residues.length, 70);
  assert.equal(capsid.residues.filter((residue) => residue.resName === 'MSE').length, 4);

  const lacRecords = parsePdb(
    readFileSync(new URL('../data/1LCD.pdb', import.meta.url), 'utf8'),
    { model: 1, includeHetatm: true },
  );
  assert.equal(lacRecords.residues.some((residue) => residue.resName === 'HOH'), false);
  assert.equal(
    lacRecords.residues.filter((residue) => ['B', 'C'].includes(residue.chainId) && residue.resName.startsWith('D')).length,
    22,
  );
  assert.equal(lacRecords.residues.some((residue) => residue.resName === 'NA'), true);
});

test('Elements derives real non-zero secondary-structure percentages from each PDB', () => {
  for (const pdbId of Object.keys(proteinDefinitions)) {
    const structure = primaryStructure(pdbId);
    const elements = structureElements(structure);
    assert.equal(elements.every(({ count, percentage }) => count > 0 && percentage > 0), true, pdbId);
    assert.equal(elements.reduce((sum, element) => sum + element.count, 0), structure.residues.length, pdbId);
  }

  assert.deepEqual(
    structureElements(primaryStructure('2BEG')).map(({ type, percentage }) => [type, percentage]),
    [['E', 77], ['C', 23]],
  );
  assert.deepEqual(
    structureElements(primaryStructure('1PWC')).map(({ type }) => type),
    ['H', 'E', 'G', 'C'],
  );
});
