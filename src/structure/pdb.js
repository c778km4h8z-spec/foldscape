const THREE_TO_ONE = {
  ALA: 'A', ARG: 'R', ASN: 'N', ASP: 'D', CYS: 'C', GLN: 'Q', GLU: 'E', GLY: 'G',
  HIS: 'H', ILE: 'I', LEU: 'L', LYS: 'K', MET: 'M', PHE: 'F', PRO: 'P', SER: 'S',
  THR: 'T', TRP: 'W', TYR: 'Y', VAL: 'V', SEC: 'U', PYL: 'O', ASX: 'B', GLX: 'Z',
  MSE: 'M', HYP: 'P', CSO: 'C', SEP: 'S', TPO: 'T', PTR: 'Y',
};

const WATER_NAMES = new Set(['HOH', 'WAT', 'DOD']);

const COVALENT_RADII = {
  H: 0.31, C: 0.76, N: 0.71, O: 0.66, F: 0.57, P: 1.07, S: 1.05,
  CL: 1.02, BR: 1.20, I: 1.39, FE: 1.24, MG: 1.30, ZN: 1.22, CA: 1.74,
};

function integer(value) {
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function decimal(value) {
  const parsed = Number.parseFloat(value.trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function elementFromAtomName(atomName) {
  const cleaned = atomName.replace(/[0-9]/g, '').trim().toUpperCase();
  if (cleaned.startsWith('CL')) return 'CL';
  if (cleaned.startsWith('BR')) return 'BR';
  return cleaned[0] || 'C';
}

function parseSecondaryRange(line) {
  if (line.startsWith('HELIX ')) {
    const helixClass = integer(line.slice(38, 40));
    return {
      type: helixClass === 5 ? 'G' : helixClass === 3 ? 'I' : 'H',
      helixClass,
      startChain: line.slice(19, 20).trim() || '_',
      startSeq: integer(line.slice(21, 25)),
      endChain: line.slice(31, 32).trim() || '_',
      endSeq: integer(line.slice(33, 37)),
    };
  }
  if (line.startsWith('SHEET ')) {
    return {
      type: 'E',
      startChain: line.slice(21, 22).trim() || '_',
      startSeq: integer(line.slice(22, 26)),
      endChain: line.slice(32, 33).trim() || '_',
      endSeq: integer(line.slice(33, 37)),
    };
  }
  return null;
}

function residueInRange(residue, range) {
  if (range.startChain !== range.endChain || residue.chainId !== range.startChain) return false;
  return residue.resSeq >= range.startSeq && residue.resSeq <= range.endSeq;
}

function computeBounds(atoms) {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  atoms.forEach(({ x, y, z }) => {
    min.x = Math.min(min.x, x); min.y = Math.min(min.y, y); min.z = Math.min(min.z, z);
    max.x = Math.max(max.x, x); max.y = Math.max(max.y, y); max.z = Math.max(max.z, z);
  });
  if (!atoms.length) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 }, center: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 }, radius: 0 };
  const center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
  const size = { x: max.x - min.x, y: max.y - min.y, z: max.z - min.z };
  const radius = atoms.reduce((largest, atom) => Math.max(largest, Math.hypot(atom.x - center.x, atom.y - center.y, atom.z - center.z)), 0);
  return { min, max, center, size, radius };
}

export function parsePdb(text, options = {}) {
  const includeHetatm = Boolean(options.includeHetatm);
  const includeProteinHetatm = Boolean(options.includeProteinHetatm);
  const includeWater = Boolean(options.includeWater);
  const selectedModel = options.model ?? 1;
  const requestedChains = options.chains ? new Set(options.chains) : null;
  const secondaryRanges = [];
  const residues = [];
  const residueMap = new Map();
  const atoms = [];
  let pdbId = '';
  let currentModel = 1;
  let hasExplicitModels = false;

  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('HEADER')) pdbId = line.slice(62, 66).trim();
    const secondary = parseSecondaryRange(line);
    if (secondary) secondaryRanges.push(secondary);

    if (line.startsWith('MODEL ')) {
      hasExplicitModels = true;
      currentModel = integer(line.slice(10, 14));
      continue;
    }
    if (line.startsWith('ENDMDL')) {
      if (hasExplicitModels && currentModel === selectedModel) break;
      continue;
    }
    if (hasExplicitModels && currentModel !== selectedModel) continue;

    const record = line.slice(0, 6).trim();
    if (record !== 'ATOM' && record !== 'HETATM') continue;

    const resName = line.slice(17, 20).trim().toUpperCase();
    if (record === 'HETATM') {
      if (!includeWater && WATER_NAMES.has(resName)) continue;
      if (!includeHetatm && !(includeProteinHetatm && isProteinResidueName(resName))) continue;
    }

    const altLoc = line.slice(16, 17).trim();
    if (altLoc && altLoc !== 'A') continue;
    const chainId = line.slice(21, 22).trim() || '_';
    if (requestedChains && !requestedChains.has(chainId)) continue;

    const resSeq = integer(line.slice(22, 26));
    const insertionCode = line.slice(26, 27).trim();
    const residueKey = `${chainId}:${resSeq}:${insertionCode}`;
    let residue = residueMap.get(residueKey);
    if (!residue) {
      residue = {
        index: residues.length,
        key: residueKey,
        chainId,
        resSeq,
        insertionCode,
        resName,
        oneLetter: THREE_TO_ONE[resName] || 'X',
        secondary: 'C',
        isHetatm: record === 'HETATM',
        atoms: [],
        atomByName: Object.create(null),
      };
      residueMap.set(residueKey, residue);
      residues.push(residue);
    }

    if (record === 'ATOM') residue.isHetatm = false;
    const atomName = line.slice(12, 16).trim().toUpperCase();
    const element = (line.slice(76, 78).trim() || elementFromAtomName(atomName)).toUpperCase();
    const occupancy = decimal(line.slice(54, 60));
    const selectionScore = (altLoc === '' ? 2 : 1) + occupancy;
    const existingAtom = residue.atomByName[atomName];
    if (existingAtom && existingAtom.selectionScore >= selectionScore) continue;
    const atom = {
      index: existingAtom?.index ?? atoms.length,
      serial: integer(line.slice(6, 11)),
      name: atomName,
      element,
      recordType: record,
      altLoc,
      resName,
      resSeq,
      chainId,
      residueIndex: residue.index,
      x: decimal(line.slice(30, 38)),
      y: decimal(line.slice(38, 46)),
      z: decimal(line.slice(46, 54)),
      occupancy,
      bFactor: decimal(line.slice(60, 66)),
      selectionScore,
    };
    if (existingAtom) {
      Object.assign(existingAtom, atom);
      continue;
    }
    atoms.push(atom);
    residue.atoms.push(atom);
    residue.atomByName[atomName] = atom;
  }

  residues.forEach((residue) => {
    const helix = secondaryRanges.find((range) => range.type !== 'E' && residueInRange(residue, range));
    const sheet = secondaryRanges.find((range) => range.type === 'E' && residueInRange(residue, range));
    residue.secondary = helix ? helix.type : sheet ? 'E' : 'C';
    residue.ca = residue.atomByName.CA || null;
    residue.n = residue.atomByName.N || null;
    residue.c = residue.atomByName.C || null;
    residue.o = residue.atomByName.O || null;
    residue.cb = residue.atomByName.CB || null;
  });

  const chains = [...new Set(residues.map(({ chainId }) => chainId))];
  const bounds = computeBounds(atoms);
  return {
    pdbId,
    atoms,
    residues,
    chains,
    bounds,
    sequence: residues.map(({ oneLetter }) => oneLetter).join(''),
    secondaryRanges,
  };
}

export function isProteinResidueName(resName) {
  return Boolean(THREE_TO_ONE[resName]);
}

export function selectResidues(structure, predicate) {
  const residues = [];
  const atoms = [];

  structure.residues.filter(predicate).forEach((sourceResidue) => {
    const residue = {
      ...sourceResidue,
      index: residues.length,
      atoms: [],
      atomByName: Object.create(null),
    };
    sourceResidue.atoms.forEach((sourceAtom) => {
      const atom = { ...sourceAtom, index: atoms.length, residueIndex: residue.index };
      atoms.push(atom);
      residue.atoms.push(atom);
      residue.atomByName[atom.name] = atom;
    });
    residue.ca = residue.atomByName.CA || null;
    residue.n = residue.atomByName.N || null;
    residue.c = residue.atomByName.C || null;
    residue.o = residue.atomByName.O || null;
    residue.cb = residue.atomByName.CB || null;
    residues.push(residue);
  });

  return {
    ...structure,
    atoms,
    residues,
    chains: [...new Set(residues.map(({ chainId }) => chainId))],
    bounds: computeBounds(atoms),
    sequence: residues.map(({ oneLetter }) => oneLetter).join(''),
  };
}

export function inferCovalentBonds(atoms) {
  const cellSize = 2.4;
  const grid = new Map();
  const bonds = [];
  const heavyAtoms = atoms.filter(({ element }) => element !== 'H');
  const cellKey = (x, y, z) => `${x}:${y}:${z}`;

  heavyAtoms.forEach((atom) => {
    const cx = Math.floor(atom.x / cellSize);
    const cy = Math.floor(atom.y / cellSize);
    const cz = Math.floor(atom.z / cellSize);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          const neighbours = grid.get(cellKey(cx + dx, cy + dy, cz + dz));
          if (!neighbours) continue;
          neighbours.forEach((other) => {
            if (atom.chainId !== other.chainId) return;
            const distance = Math.hypot(atom.x - other.x, atom.y - other.y, atom.z - other.z);
            const maxDistance = (COVALENT_RADII[atom.element] || 0.77) + (COVALENT_RADII[other.element] || 0.77) + 0.42;
            if (distance >= 0.45 && distance <= Math.min(maxDistance, 2.25)) bonds.push([other.index, atom.index]);
          });
        }
      }
    }
    const key = cellKey(cx, cy, cz);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(atom);
  });
  return bonds;
}

export function backboneChains(structure) {
  const chains = [];
  let current = [];
  structure.residues.forEach((residue) => {
    if (!residue.ca) return;
    const previous = current.at(-1);
    const gap = previous && Math.hypot(residue.ca.x - previous.ca.x, residue.ca.y - previous.ca.y, residue.ca.z - previous.ca.z) > 5.2;
    if (previous && (previous.chainId !== residue.chainId || gap)) {
      if (current.length > 1) chains.push(current);
      current = [];
    }
    current.push(residue);
  });
  if (current.length > 1) chains.push(current);
  return chains;
}
