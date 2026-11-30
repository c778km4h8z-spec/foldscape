import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { estimateResidueFoldedness, foldednessForDisplayResidue } from '../src/folding/residue-foldedness.js';
import { createAnnotationAnchors } from '../src/structure/annotations.js';
import { nearestResidueToPoint } from '../src/structure/ProteinRenderer.js';
import { isProteinResidueName, parsePdb, selectResidues } from '../src/structure/pdb.js';
import { mixSelectionTint, residueSelectionWeight, spatialSelectionWeight } from '../src/structure/selection-highlight.js';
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

test('Sequence foldedness is local, deterministic, and reaches exact endpoints', () => {
  const ubiquitin = primaryStructure('1UBI', ['A']);
  const atZero = estimateResidueFoldedness(ubiquitin, 0);
  const atForty = estimateResidueFoldedness(ubiquitin, 40);
  const repeated = estimateResidueFoldedness(ubiquitin, 40);
  const atNative = estimateResidueFoldedness(ubiquitin, 100);

  assert.equal([...atZero.values()].every((value) => value === 0), true);
  assert.equal([...atNative.values()].every((value) => value === 1), true);
  assert.deepEqual([...atForty.entries()], [...repeated.entries()]);
  assert.ok(new Set([...atForty.values()].map((value) => value.toFixed(2))).size >= 2);
  assert.ok([...atForty.values()].some((value) => value >= 0.5));
  assert.ok([...atForty.values()].some((value) => value < 0.1));

  // Helices and strands form before loops.
  const mean = (predicate) => {
    const values = ubiquitin.residues.filter(predicate).map((residue) => atForty.get(residue.key));
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  };
  assert.ok(mean((residue) => residue.secondary !== 'C') > mean((residue) => residue.secondary === 'C') + 0.3);
});

test('homomer Sequence foldedness averages equivalent assembly residues', () => {
  const amyloid = primaryStructure('2BEG', ['A', 'B', 'C', 'D', 'E']);
  const view = createSequenceView(amyloid);
  const foldedness = estimateResidueFoldedness(amyloid, 40);
  const firstDisplayKey = view.displayResidues[0].key;
  const sources = [...view.sourceKeyToDisplayKey.entries()]
    .filter(([, displayKey]) => displayKey === firstDisplayKey)
    .map(([sourceKey]) => foldedness.get(sourceKey));
  const expected = sources.reduce((sum, value) => sum + value, 0) / sources.length;

  assert.equal(foldednessForDisplayResidue(view, foldedness, firstDisplayKey), expected);
});

test('selection tint falls off smoothly without creating an atom-like marker', () => {
  assert.equal(residueSelectionWeight(10, 10), 1);
  assert.ok(residueSelectionWeight(11, 10) > 0);
  assert.equal(residueSelectionWeight(13, 10), 0);
  assert.equal(spatialSelectionWeight(0), 1);
  assert.equal(spatialSelectionWeight(5), 0);
  [...mixSelectionTint(0.2, 0.4, 0.6, 0)].forEach((value, index) => {
    assert.ok(Math.abs(value - [0.2, 0.4, 0.6][index]) < 1e-6);
  });
  const selected = mixSelectionTint(0.2, 0.4, 0.6, 1);
  assert.ok(selected[0] > 0.8 && selected[1] > 0.7 && selected[2] > 0.7);
});
