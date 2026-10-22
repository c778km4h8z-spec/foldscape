import ubiquitinPdb from '../../data/1UBI.pdb?raw';
import enolasePdb from '../../data/3ENL.pdb?raw';
import { parsePdb } from './pdb.js';

const pdbSources = new Map([
  ['1UBI', ubiquitinPdb],
  ['3ENL', enolasePdb],
]);

const structureCache = new Map();

export function hasLocalStructure(pdbId) {
  return pdbSources.has(pdbId);
}

export function getLocalStructure(pdbId) {
  if (!pdbSources.has(pdbId)) return null;
  if (!structureCache.has(pdbId)) {
    structureCache.set(pdbId, parsePdb(pdbSources.get(pdbId)));
  }
  return structureCache.get(pdbId);
}

export function localStructureIds() {
  return [...pdbSources.keys()];
}
