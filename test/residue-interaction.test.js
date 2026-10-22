import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createAnnotationAnchors } from '../src/structure/annotations.js';
import { nearestResidueToPoint } from '../src/structure/ProteinRenderer.js';
import { isProteinResidueName, parsePdb, selectResidues } from '../src/structure/pdb.js';
import { createSequenceView, displayKeyForResidue, isSequenceGap } from '../src/structure/sequence.js';

function primaryStructure(pdbId, chains, model = 1) {
  const parsed = parsePdb(
    readFileSync(new URL(`../data/${pdbId}.pdb`, import.meta.url), 'utf8'),
    { model, chains, includeProteinHetatm: true },
  );
  return selectResidues(parsed, (residue) => isProteinResidueName(residue.resName));
}

test('homomer Sequence views show one representative chain but retain assembly totals', () => {
  const protease = primaryStructure('3AID', ['A', 'B']);
  const amyloid = primaryStructure('2BEG', ['A', 'B', 'C', 'D', 'E']);
  const proteaseView = createSequenceView(protease);
  const amyloidView = createSequenceView(amyloid);

  assert.equal(proteaseView.isHomomer, true);
  assert.equal(proteaseView.displayResidues.length, 99);
  assert.equal(proteaseView.assemblyResidueCount, 198);
  assert.equal(amyloidView.displayResidues.length, 26);
  assert.equal(amyloidView.assemblyResidueCount, 130);

  const chainBResidue = protease.residues.find((residue) => residue.chainId === 'B' && residue.resSeq === 50);
  const displayKey = displayKeyForResidue(proteaseView, chainBResidue.key);
  assert.equal(displayKey, protease.residues.find((residue) => residue.chainId === 'A' && residue.resSeq === 50).key);
});

test('Sequence gaps are detected from PDB numbering and chain boundaries', () => {
  assert.equal(isSequenceGap({ chainId: 'A', resSeq: 2 }, { chainId: 'A', resSeq: 3 }), false);
  assert.equal(isSequenceGap({ chainId: 'A', resSeq: 2 }, { chainId: 'A', resSeq: 5 }), true);
  assert.equal(isSequenceGap({ chainId: 'A', resSeq: 99 }, { chainId: 'B', resSeq: 1 }), true);
});

test('annotation anchors always refer to real residues and hide absent helix types', () => {
  const ubiquitin = primaryStructure('1UBI', ['A']);
  const amyloid = primaryStructure('2BEG', ['A', 'B', 'C', 'D', 'E']);
  const ubiquitinAnchors = createAnnotationAnchors(ubiquitin);
  const amyloidAnchors = createAnnotationAnchors(amyloid);

  Object.values(ubiquitinAnchors).filter(Boolean).forEach((anchor) => {
    assert.equal(ubiquitin.residues.some((residue) => residue.key === anchor.residueKey), true);
  });
  assert.ok(amyloidAnchors.beta);
  assert.equal(amyloidAnchors.helix, null);
});

test('surface nearest-heavy-atom lookup returns the owning residue', () => {
  const ubiquitin = primaryStructure('1UBI', ['A']);
  const atom = ubiquitin.residues[20].atoms.find(({ element }) => element !== 'H');
  const residue = nearestResidueToPoint(ubiquitin, { x: atom.x + 0.01, y: atom.y, z: atom.z });
  assert.equal(residue.key, ubiquitin.residues[20].key);
});
