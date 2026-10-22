import test from 'node:test';
import assert from 'node:assert/strict';
import { getState, initialState, resetState, setState } from '../src/state.js';

test('initial state matches the locked reference default', () => {
  resetState();
  assert.deepEqual(getState(), { ...initialState });
  assert.equal(getState().proteinId, '1UBI');
  assert.equal(getState().mode, 'fold');
  assert.equal(getState().stage, 100);
  assert.equal(getState().temperature, 300);
  assert.equal(getState().hoveredResidueKey, null);
  assert.equal(getState().selectedResidueKey, 'A:10:');
});

test('state updates are immutable to callers', () => {
  resetState();
  const next = setState({ representation: 'surface' });
  next.representation = 'atoms';
  assert.equal(getState().representation, 'surface');
});
