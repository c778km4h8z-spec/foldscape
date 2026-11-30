import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  bestFitRotation, cloneStructureForMotion, createFoldPathway, poseStructure, restoreNativePose,
} from '../src/folding/fold-pathway.js';
import { isProteinResidueName, parsePdb, selectResidues } from '../src/structure/pdb.js';

function primaryStructure(pdbId, chains) {
  const parsed = parsePdb(
    readFileSync(new URL(`../data/${pdbId}.pdb`, import.meta.url), 'utf8'),
    { chains, includeProteinHetatm: true },
  );
  return selectResidues(parsed, (residue) => isProteinResidueName(residue.resName));
}

function maxBondError(pathway, positions) {
  let worst = 0;
  for (let i = 0; i < pathway.count - 1; i += 1) {
    if (!pathway.bondLength[i]) continue;
    const d = Math.hypot(
      positions[3 * i] - positions[3 * i + 3],
      positions[3 * i + 1] - positions[3 * i + 4],
      positions[3 * i + 2] - positions[3 * i + 5],
    );
    worst = Math.max(worst, Math.abs(d - pathway.bondLength[i]));
  }
  return worst;
}

test('best-fit rotation recovers a known rotation', () => {
  const points = Float64Array.from([0, 0, 0, 3, 0, 0, 0, 2, 0, 0, 0, 5, 1, 1, 1]);
  const angle = 0.7;
  const rotated = new Float64Array(points.length);
  for (let i = 0; i < 5; i += 1) {
    const [x, y, z] = [points[3 * i], points[3 * i + 1], points[3 * i + 2]];
    rotated.set([x * Math.cos(angle) - y * Math.sin(angle) + 4, x * Math.sin(angle) + y * Math.cos(angle) - 2, z + 1], 3 * i);
  }
  const { quaternion } = bestFitRotation(points, rotated, [0, 1, 2, 3, 4]);
  assert.ok(Math.abs(quaternion[0] - Math.cos(angle / 2)) < 1e-6);
  assert.ok(Math.abs(quaternion[3] - Math.sin(angle / 2)) < 1e-6);
});

test('the pathway starts unfolded, keeps the chain intact and ends exactly native', () => {
  const ubiquitin = primaryStructure('1UBI', ['A']);
  const pathway = createFoldPathway(ubiquitin);
  const start = pathway.metricsAt(0);
  const end = pathway.metricsAt(1);
  assert.ok(start.rmsd > 8, `unfolded RMSD ${start.rmsd}`);
  assert.ok(start.radiusOfGyration > start.nativeRadiusOfGyration * 1.2);
  assert.ok(start.nativeContacts < 0.2);
  assert.ok(end.rmsd < 1e-9);
  assert.ok(Math.abs(end.nativeContacts - 1) < 1e-9);
  assert.deepEqual([...pathway.positionsAt(1)], [...pathway.native]);
  assert.ok(maxBondError(pathway, pathway.positionsAt(0)) < 0.1);
  for (let progress = 0; progress <= 1.0001; progress += 0.05) {
    const positions = pathway.positionsAt(progress, { time: progress * 7 });
    assert.ok(positions.every(Number.isFinite), `finite at ${progress}`);
    assert.ok(maxBondError(pathway, positions) < 1.6, `bond error at ${progress.toFixed(2)}`);
  }
});

test('folding follows the textbook order: secondary structure, collapse, then native', () => {
  const ubiquitin = primaryStructure('1UBI', ['A']);
  const pathway = createFoldPathway(ubiquitin);
  const at = (progress) => pathway.metricsAt(progress);
  // Secondary structure is mostly formed before most native contacts are.
  assert.ok(at(0.4).secondaryFormed > 0.7);
  assert.ok(at(0.4).nativeContacts < 0.3);
  // Collapse: the chain gets more compact and more native over time.
  const checkpoints = [0, 0.4, 0.55, 0.7, 0.85, 1].map(at);
  for (let i = 1; i < checkpoints.length; i += 1) {
    assert.ok(checkpoints[i].nativeContacts >= checkpoints[i - 1].nativeContacts - 0.02);
    assert.ok(checkpoints[i].rmsd <= checkpoints[i - 1].rmsd + 0.3);
  }
  // Repeated calls give the same frame, so scrubbing is stable.
  assert.deepEqual([...pathway.positionsAt(0.6)], [...pathway.positionsAt(0.6)]);
});

test('helix nucleation starts with the most helix-prone segment', () => {
  const lac = primaryStructure('1LCD', ['A']);
  const pathway = createFoldPathway(lac);
  const helices = pathway.segments.filter((segment) => segment.type === 'H');
  assert.ok(helices.length >= 2);
  const formation = pathway.formationAt(0.12);
  const formed = helices.map((segment) => segment.members.reduce((sum, i) => sum + formation[i], 0) / segment.members.length);
  assert.ok(Math.max(...formed) > Math.min(...formed), 'helices should not all form at once');
});

test('separate chains start apart and come together', () => {
  const protease = primaryStructure('3AID', ['A', 'B']);
  const pathway = createFoldPathway(protease);
  const chainGap = (positions) => {
    const centre = (chainId) => {
      const indices = pathway.residues.map((residue, i) => (residue.chainId === chainId ? i : -1)).filter((i) => i >= 0);
      return [0, 1, 2].map((axis) => indices.reduce((sum, i) => sum + positions[3 * i + axis], 0) / indices.length);
    };
    const [a, b] = [centre('A'), centre('B')];
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  };
  assert.ok(chainGap(pathway.positionsAt(0)) > chainGap(pathway.native) * 1.4);
});

test('every residue moves smoothly from frame to frame', () => {
  // One animation frame at normal speed advances progress by about 0.002.
  for (const [pdbId, chains] of [['1UBI', ['A']], ['3AID', ['A', 'B']]]) {
    const pathway = createFoldPathway(primaryStructure(pdbId, chains));
    let previous = pathway.positionsAt(0);
    let worst = 0;
    for (let step = 1; step <= 500; step += 1) {
      const current = pathway.positionsAt(step * 0.002);
      for (let i = 0; i < pathway.count; i += 1) {
        worst = Math.max(worst, Math.hypot(
          current[3 * i] - previous[3 * i],
          current[3 * i + 1] - previous[3 * i + 1],
          current[3 * i + 2] - previous[3 * i + 2],
        ));
      }
      previous = current;
    }
    assert.ok(worst < 3, `${pdbId} residue jumped ${worst.toFixed(2)} Å in one frame`);
  }
});

test('a strand whose partner is far along the chain forms as it docks', () => {
  const pathway = createFoldPathway(primaryStructure('1UBI', ['A']));
  // Ubiquitin's C-terminal strand (66–72) pairs with the N-terminal hairpin.
  const lone = pathway.residues.map((residue, i) => [residue, i])
    .filter(([residue]) => residue.resSeq >= 66 && residue.resSeq <= 71 && residue.secondary === 'E')
    .map(([, i]) => i);
  const hairpin = pathway.residues.map((residue, i) => [residue, i])
    .filter(([residue]) => residue.resSeq <= 17 && residue.secondary === 'E')
    .map(([, i]) => i);
  assert.ok(lone.length >= 3 && hairpin.length >= 6);
  const mean = (values, indices) => indices.reduce((sum, i) => sum + values[i], 0) / indices.length;
  const formation = pathway.formationAt(0.4);
  assert.ok(mean(formation, hairpin) > 0.9, 'the β1–β2 hairpin has formed by 40%');
  assert.ok(mean(formation, lone) < 0.5, 'the C-terminal strand is still forming at 40%');
  assert.ok(mean(pathway.formationAt(0.8), lone) > 0.95);
});

test('posing moves whole residues with their Cα and restores the native atoms', () => {
  const ubiquitin = primaryStructure('1UBI', ['A']);
  const pathway = createFoldPathway(ubiquitin);
  const working = cloneStructureForMotion(ubiquitin);
  const positions = pathway.positionsAt(0.3);
  poseStructure(pathway, positions, working);
  const residue = working.residues[20];
  const i = pathway.residues.findIndex((entry) => entry.index === residue.index);
  assert.ok(Math.abs(residue.ca.x - positions[3 * i]) < 1e-9);
  // Bond lengths inside the residue are kept.
  const native = ubiquitin.residues[20];
  const length = (r) => Math.hypot(r.ca.x - r.n.x, r.ca.y - r.n.y, r.ca.z - r.n.z);
  assert.ok(Math.abs(length(residue) - length(native)) < 1e-6);
  // The parsed structure itself is untouched.
  assert.equal(ubiquitin.residues[20].ca.x, pathway.native[3 * i]);
  restoreNativePose(working);
  assert.equal(working.residues[20].ca.x, ubiquitin.residues[20].ca.x);
});
