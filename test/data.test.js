import test from 'node:test';
import assert from 'node:assert/strict';
import { proteinById, proteins, stageForProgress } from '../src/data/proteins.js';

test('catalogue contains the ten locked reference proteins', () => {
  assert.equal(proteins.length, 10);
  assert.deepEqual(proteins.map(({ id }) => id), ['1UBI', '1EJG', '1LCD', '1A8O', '3AID', '1AKE', '3MHT', '1PWC', '3ENL', '2BEG']);
});

test('the default reference protein has the expected shell values', () => {
  const ubiquitin = proteinById('1UBI');
  assert.equal(ubiquitin.length, 76);
  assert.equal(ubiquitin.sequence.length, 76);
  assert.equal(ubiquitin.energy, -6.6);
});

test('folding progress maps to five deterministic stages', () => {
  assert.equal(stageForProgress(0).id, 1);
  assert.equal(stageForProgress(14).id, 2);
  assert.equal(stageForProgress(40).id, 3);
  assert.equal(stageForProgress(64).id, 4);
  assert.equal(stageForProgress(88).id, 5);
  assert.equal(stageForProgress(100).id, 5);
});
