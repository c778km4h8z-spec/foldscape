import { aminoAcidInfo } from '../structure/residue-data.js';

/*
 * A deterministic folding pathway for teaching.
 *
 * It is not a simulation. It turns the experimental (or predicted) structure
 * into a believable path that follows the textbook order of events:
 *
 *   1. unfolded chain   – a self-avoiding random coil with real Cα spacing
 *   2. secondary        – helices nucleate and zip outwards; β-hairpins
 *                         (short-range pairs) form before long-range strands
 *   3. collapse         – buried, water-shy residues gather first into an
 *                         expanded "molten globule" that already has the
 *                         native topology
 *   4. tertiary packing – the globule tightens; exposed loops settle last
 *   5. native           – exactly the PDB coordinates
 *
 * Every position is a pure function of progress (0–1), so scrubbing back and
 * forth always gives the same frame.
 */

const HELIX_TYPES = new Set(['H', 'G', 'I']);
const GAP_DISTANCE = 5.2;
const CONTACT_CUTOFF = 8;
const CLASH_DISTANCE = 3.9;
// Strands whose nearest partner is further than this along the chain only
// form when the chain collapses and brings the partner close.
const LONG_RANGE_PAIRING = 20;
const RELAX_ITERATIONS = 16;
const CLASH_FADE = 2.4;
const RELAX_KEY_STEP = 0.02;

// Pace & Scholtz (1998) helix propensity, kcal/mol relative to alanine.
const HELIX_PENALTY = {
  A: 0, L: 0.21, R: 0.21, M: 0.24, K: 0.26, Q: 0.39, E: 0.40, I: 0.41, W: 0.49, S: 0.50,
  Y: 0.53, F: 0.54, H: 0.61, V: 0.61, N: 0.65, T: 0.66, C: 0.68, D: 0.69, G: 1.0, P: 3.16,
};

export const FOLD_TIMING = Object.freeze({
  helixStart: 0.04, helixSpread: 0.16, helixDuration: 0.12,
  strandStart: 0.17, strandSpread: 0.15, strandDuration: 0.13,
  collapseStart: 0.30, collapseSpread: 0.22, collapseDuration: 0.36,
  globuleExpansion: 0.32, globuleEnd: [0.52, 0.92],
  chainSeparation: 0.85, chainGap: 15, chainDock: [0.34, 0.84], chainStagger: 0.26,
  settle: [0.86, 1],
});

function clamp01(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function smoothstep(edge0, edge1, value) {
  const t = clamp01((value - edge0) / Math.max(1e-9, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashText(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function distance(array, i, j) {
  const dx = array[3 * i] - array[3 * j];
  const dy = array[3 * i + 1] - array[3 * j + 1];
  const dz = array[3 * i + 2] - array[3 * j + 2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function centroid(array, indices) {
  const c = [0, 0, 0];
  indices.forEach((i) => { c[0] += array[3 * i]; c[1] += array[3 * i + 1]; c[2] += array[3 * i + 2]; });
  const count = Math.max(1, indices.length);
  return [c[0] / count, c[1] / count, c[2] / count];
}

// ---------------------------------------------------------------- rotations

function jacobiLargestEigenvector(matrix) {
  const a = matrix.map((row) => row.slice());
  const v = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 40; sweep += 1) {
    let off = 0;
    for (let p = 0; p < 4; p += 1) for (let q = p + 1; q < 4; q += 1) off += a[p][q] * a[p][q];
    if (off < 1e-18) break;
    for (let p = 0; p < 4; p += 1) {
      for (let q = p + 1; q < 4; q += 1) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 4; k += 1) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 4; k += 1) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 4; k += 1) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  let best = 0;
  for (let k = 1; k < 4; k += 1) if (a[k][k] > a[best][best]) best = k;
  const q = [v[0][best], v[1][best], v[2][best], v[3][best]];
  const norm = Math.hypot(...q) || 1;
  const sign = q[0] < 0 ? -1 : 1;
  return q.map((value) => (value / norm) * sign);
}

/**
 * Horn's quaternion method: the rotation (w, x, y, z) that best maps the
 * points `indices` of `from` onto the same points of `to` (both centred on
 * their own centroids).
 */
export function bestFitRotation(from, to, indices) {
  const cf = centroid(from, indices);
  const ct = centroid(to, indices);
  let sxx = 0; let sxy = 0; let sxz = 0;
  let syx = 0; let syy = 0; let syz = 0;
  let szx = 0; let szy = 0; let szz = 0;
  indices.forEach((i) => {
    const ax = from[3 * i] - cf[0]; const ay = from[3 * i + 1] - cf[1]; const az = from[3 * i + 2] - cf[2];
    const bx = to[3 * i] - ct[0]; const by = to[3 * i + 1] - ct[1]; const bz = to[3 * i + 2] - ct[2];
    sxx += ax * bx; sxy += ax * by; sxz += ax * bz;
    syx += ay * bx; syy += ay * by; syz += ay * bz;
    szx += az * bx; szy += az * by; szz += az * bz;
  });
  const quaternion = jacobiLargestEigenvector([
    [sxx + syy + szz, syz - szy, szx - sxz, sxy - syx],
    [syz - szy, sxx - syy - szz, sxy + syx, szx + sxz],
    [szx - sxz, sxy + syx, -sxx + syy - szz, syz + szy],
    [sxy - syx, szx + sxz, syz + szy, -sxx - syy + szz],
  ]);
  return { quaternion, fromCentre: cf, toCentre: ct };
}

function rotate(q, x, y, z, out, offset) {
  const [w, qx, qy, qz] = q;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  out[offset] = x + w * tx + (qy * tz - qz * ty);
  out[offset + 1] = y + w * ty + (qz * tx - qx * tz);
  out[offset + 2] = z + w * tz + (qx * ty - qy * tx);
}

function slerpFromIdentity(q, t) {
  const w = Math.min(1, Math.max(-1, q[0]));
  const angle = Math.acos(w);
  if (angle < 1e-6) return [1, 0, 0, 0];
  const scale = Math.sin(t * angle) / Math.sin(angle);
  return [Math.cos(t * angle), q[1] * scale, q[2] * scale, q[3] * scale];
}

// ------------------------------------------------------------- the pathway

function classify(residue) {
  if (HELIX_TYPES.has(residue.secondary)) return 'H';
  if (residue.secondary === 'E') return 'E';
  return 'C';
}

function buildPieces(residues, native) {
  const pieces = [];
  let current = null;
  residues.forEach((residue, i) => {
    const previous = residues[i - 1];
    const broken = !previous
      || previous.chainId !== residue.chainId
      || distance(native, i - 1, i) > GAP_DISTANCE;
    if (broken) {
      current = { start: i, end: i, chainId: residue.chainId };
      pieces.push(current);
    } else {
      current.end = i;
    }
  });
  return pieces;
}

function buildSegments(residues, pieces) {
  const segments = [];
  pieces.forEach((piece) => {
    let start = piece.start;
    for (let i = piece.start; i <= piece.end + 1; i += 1) {
      const type = i <= piece.end ? classify(residues[i]) : null;
      if (i > piece.start && type !== classify(residues[start])) {
        const segmentType = classify(residues[start]);
        const length = i - start;
        if (segmentType !== 'C' && length >= 3) {
          segments.push({ type: segmentType, start, end: i - 1, members: Array.from({ length }, (_, k) => start + k) });
        }
        start = i;
      }
    }
  });
  return segments;
}

/**
 * Strands joined by a short turn that pair with each other in the native
 * structure (β-hairpins and meanders) fold as one local unit, zipping up from
 * the turn. Long-range strands stay separate and only pair during collapse.
 */
function mergeHairpins(segments, native, pieceOf, maxTurn = 8, maxLength = 56) {
  const strands = segments.filter((segment) => segment.type === 'E').sort((a, b) => a.start - b.start);
  const parent = new Map(strands.map((segment) => [segment, segment]));
  const find = (segment) => (parent.get(segment) === segment ? segment : find(parent.get(segment)));
  const turns = new Map();
  for (let k = 0; k + 1 < strands.length; k += 1) {
    const first = strands[k];
    const second = strands[k + 1];
    if (pieceOf[first.end] !== pieceOf[second.start] || second.start - first.end - 1 > maxTurn) continue;
    let paired = 0;
    first.members.forEach((i) => second.members.forEach((j) => { if (distance(native, i, j) < 5.6) paired += 1; }));
    if (paired < 2) continue;
    const root = find(first);
    if (second.end - root.start + 1 > maxLength) continue;
    parent.set(find(second), root);
    if (!turns.has(root)) turns.set(root, []);
    turns.get(root).push((first.end + second.start) / 2);
  }
  const groups = new Map();
  strands.forEach((segment) => {
    const root = find(segment);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(segment);
  });
  const merged = new Set();
  const units = [];
  groups.forEach((members, root) => {
    if (members.length < 2) return;
    members.forEach((segment) => merged.add(segment));
    const start = Math.min(...members.map((segment) => segment.start));
    const end = Math.max(...members.map((segment) => segment.end));
    units.push({
      type: 'B',
      start,
      end,
      members: Array.from({ length: end - start + 1 }, (_, k) => start + k),
      turns: turns.get(root) ?? [(start + end) / 2],
    });
  });
  return segments.filter((segment) => !merged.has(segment)).concat(units).sort((a, b) => a.start - b.start);
}

function neighbourCounts(native, n) {
  const counts = new Float64Array(n);
  const cell = 10;
  const grid = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  for (let i = 0; i < n; i += 1) {
    const k = key(Math.floor(native[3 * i] / cell), Math.floor(native[3 * i + 1] / cell), Math.floor(native[3 * i + 2] / cell));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  for (let i = 0; i < n; i += 1) {
    const cx = Math.floor(native[3 * i] / cell);
    const cy = Math.floor(native[3 * i + 1] / cell);
    const cz = Math.floor(native[3 * i + 2] / cell);
    for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) for (let dz = -1; dz <= 1; dz += 1) {
      (grid.get(key(cx + dx, cy + dy, cz + dz)) ?? []).forEach((j) => {
        if (j !== i && distance(native, i, j) < cell) counts[i] += 1;
      });
    }
  }
  return counts;
}

function rankWithin(values) {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const ranks = new Array(values.length).fill(0.5);
  if (values.length > 1) order.forEach(({ index }, rank) => { ranks[index] = rank / (values.length - 1); });
  return ranks;
}

/**
 * A self-avoiding, gently confined random walk with the native Cα spacing.
 * The virtual Cα–Cα–Cα angle of a real unfolded chain sits around 110–130°,
 * i.e. the chain turns 50–70° at every residue.
 */
function generateCoil(bonds, count, radius, random) {
  const coil = new Float64Array(count * 3);
  let dir = [random() - 0.5, random() - 0.5, random() - 0.5];
  let length = Math.hypot(...dir) || 1;
  dir = dir.map((value) => value / length);
  for (let k = 1; k < count; k += 1) {
    const px = coil[3 * (k - 1)]; const py = coil[3 * (k - 1) + 1]; const pz = coil[3 * (k - 1) + 2];
    const helper = Math.abs(dir[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    let ux = dir[1] * helper[2] - dir[2] * helper[1];
    let uy = dir[2] * helper[0] - dir[0] * helper[2];
    let uz = dir[0] * helper[1] - dir[1] * helper[0];
    length = Math.hypot(ux, uy, uz);
    ux /= length; uy /= length; uz /= length;
    const vx = dir[1] * uz - dir[2] * uy;
    const vy = dir[2] * ux - dir[0] * uz;
    const vz = dir[0] * uy - dir[1] * ux;
    let best = null;
    for (let candidate = 0; candidate < 12; candidate += 1) {
      const turn = 0.85 + random() * 0.4;
      const azimuth = random() * Math.PI * 2;
      const sinTurn = Math.sin(turn);
      const nx = dir[0] * Math.cos(turn) + sinTurn * (Math.cos(azimuth) * ux + Math.sin(azimuth) * vx);
      const ny = dir[1] * Math.cos(turn) + sinTurn * (Math.cos(azimuth) * uy + Math.sin(azimuth) * vy);
      const nz = dir[2] * Math.cos(turn) + sinTurn * (Math.cos(azimuth) * uz + Math.sin(azimuth) * vz);
      const x = px + nx * bonds[k - 1];
      const y = py + ny * bonds[k - 1];
      const z = pz + nz * bonds[k - 1];
      let score = random() * 0.4 + Math.max(0, Math.hypot(x, y, z) - radius) * 1.5;
      for (let j = 0; j < k - 2; j += 1) {
        const d = Math.hypot(x - coil[3 * j], y - coil[3 * j + 1], z - coil[3 * j + 2]);
        if (d < 4.6) score += (4.6 - d) * 6;
      }
      if (!best || score < best.score) best = { score, x, y, z, dir: [nx, ny, nz] };
    }
    coil[3 * k] = best.x; coil[3 * k + 1] = best.y; coil[3 * k + 2] = best.z;
    dir = best.dir;
  }
  return coil;
}

export function createFoldPathway(structure) {
  const residues = (structure?.residues ?? []).filter((residue) => residue.ca);
  const n = residues.length;
  const native = new Float64Array(n * 3);
  residues.forEach((residue, i) => {
    native[3 * i] = residue.ca.x; native[3 * i + 1] = residue.ca.y; native[3 * i + 2] = residue.ca.z;
  });
  const all = residues.map((_, i) => i);
  const pieces = buildPieces(residues, native);
  const pieceOf = new Int32Array(n);
  pieces.forEach((piece, p) => { for (let i = piece.start; i <= piece.end; i += 1) pieceOf[i] = p; });
  const bondLength = new Float64Array(n);
  for (let i = 0; i < n - 1; i += 1) if (pieceOf[i] === pieceOf[i + 1]) bondLength[i] = distance(native, i, i + 1);

  const segments = mergeHairpins(buildSegments(residues, pieces), native, pieceOf);
  const segmentOf = new Int32Array(n).fill(-1);
  segments.forEach((segment, s) => segment.members.forEach((i) => { segmentOf[i] = s; }));

  const counts = neighbourCounts(native, n);
  const minCount = Math.min(...counts);
  const maxCount = Math.max(...counts);
  const burial = Float64Array.from(counts, (count) => (maxCount > minCount ? (count - minCount) / (maxCount - minCount) : 0.5));

  // ---- secondary structure timing
  const localOn = new Float64Array(n).fill(Infinity);
  const localOff = new Float64Array(n).fill(Infinity);
  const helices = segments.filter((segment) => segment.type === 'H');
  // Strand units: hairpins/meanders ('B') and lone strands ('E').
  const strands = segments.filter((segment) => segment.type === 'E' || segment.type === 'B');
  const helixRanks = rankWithin(helices.map((segment) => segment.members
    .reduce((sum, i) => sum + (HELIX_PENALTY[residues[i].oneLetter] ?? 0.7), 0) / segment.members.length));
  helices.forEach((segment, h) => {
    // Nucleate where a 4-residue window has the best helix propensity, then
    // propagate towards both ends (helix–coil "zipping").
    let nucleus = segment.members[Math.floor(segment.members.length / 2)];
    let bestPenalty = Infinity;
    for (let k = 0; k + 3 < segment.members.length; k += 1) {
      const penalty = segment.members.slice(k, k + 4)
        .reduce((sum, i) => sum + (HELIX_PENALTY[residues[i].oneLetter] ?? 0.7), 0);
      if (penalty < bestPenalty) { bestPenalty = penalty; nucleus = segment.members[k + 1]; }
    }
    const onset = FOLD_TIMING.helixStart + FOLD_TIMING.helixSpread * helixRanks[h];
    const span = Math.max(1, segment.members.length - 1);
    segment.members.forEach((i) => {
      localOn[i] = onset + 0.07 * Math.abs(i - nucleus) / span;
      localOff[i] = localOn[i] + FOLD_TIMING.helixDuration;
    });
  });

  // Strands need a partner. Hairpins (partner a few residues away) form
  // first; strands whose partner is far along the chain wait for collapse.
  // This is the "contact order" rule.
  const strandResidues = strands.flatMap((segment) => segment.members.filter((i) => residues[i].secondary === 'E'));
  const strandSeparation = strands.map((segment) => {
    if (segment.type === 'B') {
      return Math.log(2 + Math.min(...segment.turns.map((turn) => Math.abs(turn - segment.start))));
    }
    const separations = segment.members.map((i) => {
      let best = Infinity;
      strandResidues.forEach((j) => {
        if (segmentOf[j] === segmentOf[i]) return;
        if (distance(native, i, j) > 5.8) return;
        const separation = pieceOf[i] === pieceOf[j] ? Math.abs(i - j) : 400;
        best = Math.min(best, separation);
      });
      return best;
    }).filter(Number.isFinite);
    return separations.length ? Math.log(separations.sort((a, b) => a - b)[Math.floor(separations.length / 2)]) : Math.log(400);
  });
  const strandRanks = rankWithin(strandSeparation);
  strands.forEach((segment, s) => {
    // A lone strand whose partner is far along the chain has nothing to pair
    // with until the chain collapses, so it is formed as it docks (below).
    if (segment.type === 'E' && strandSeparation[s] > Math.log(LONG_RANGE_PAIRING)) {
      segment.formsOnDocking = true;
      return;
    }
    const onset = FOLD_TIMING.strandStart + FOLD_TIMING.strandSpread * strandRanks[s];
    const half = Math.max(1, (segment.end - segment.start) / 2);
    // Hairpins zip outwards from their turn; lone strands from the middle.
    const origins = segment.type === 'B' ? segment.turns : [(segment.start + segment.end) / 2];
    segment.members.forEach((i) => {
      const fromOrigin = Math.min(...origins.map((origin) => Math.abs(i - origin)));
      localOn[i] = onset + (segment.type === 'B' ? 0.06 : 0.04) * Math.min(1, fromOrigin / half);
      localOff[i] = localOn[i] + FOLD_TIMING.strandDuration;
    });
  });

  // ---- collapse / packing timing: buried residues first, exposed loops last
  const hydrophobic = residues.map((residue) => aminoAcidInfo(residue.oneLetter).chemistry === 'Hydrophobic');
  const placeOnRaw = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    placeOnRaw[i] = FOLD_TIMING.collapseStart + 0.03
      + FOLD_TIMING.collapseSpread * (1 - burial[i]) - (hydrophobic[i] ? 0.05 : 0);
  }
  const placeOn = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    let sum = 0; let count = 0;
    for (let k = i - 2; k <= i + 2; k += 1) {
      if (k < 0 || k >= n || pieceOf[k] !== pieceOf[i]) continue;
      sum += placeOnRaw[k]; count += 1;
    }
    placeOn[i] = sum / count;
  }
  segments.forEach((segment) => {
    const mean = segment.members.reduce((sum, i) => sum + placeOn[i], 0) / segment.members.length;
    if (segment.formsOnDocking) {
      segment.placeOn = mean - 0.03;
      segment.placeOff = Math.min(0.95, segment.placeOn + FOLD_TIMING.collapseDuration);
      // It straightens out over the first half of its approach, from the
      // middle outwards, finishing as it reaches its partner.
      const half = Math.max(1, (segment.end - segment.start) / 2);
      const middle = (segment.start + segment.end) / 2;
      const window = segment.placeOff - segment.placeOn;
      segment.members.forEach((i) => {
        localOn[i] = segment.placeOn + window * (0.1 + 0.15 * Math.min(1, Math.abs(i - middle) / half));
        localOff[i] = localOn[i] + window * 0.45;
      });
      return;
    }
    const formed = Math.max(...segment.members.map((i) => localOff[i]));
    segment.placeOn = Math.max(mean - 0.03, formed - 0.08);
    segment.placeOff = Math.min(0.95, segment.placeOn + FOLD_TIMING.collapseDuration);
  });
  const placeOff = Float64Array.from(placeOn, (onset) => Math.min(0.97, onset + FOLD_TIMING.collapseDuration + 0.04));

  // ---- centres used for the expanded molten globule and chain association
  const globalCentre = centroid(native, all);
  const chainIds = [...new Set(residues.map((residue) => residue.chainId))];
  const chainCentre = new Map(chainIds.map((chainId) => [
    chainId, centroid(native, all.filter((i) => residues[i].chainId === chainId)),
  ]));
  segments.forEach((segment) => { segment.centre = centroid(native, segment.members); });

  // ---- the unfolded state
  const seed = hashText(`${structure?.pdbId ?? ''}:${residues.map((residue) => residue.oneLetter).join('')}`);
  const random = mulberry32(seed);
  const unfolded = new Float64Array(n * 3);
  const multiChain = chainIds.length > 1;
  // Unfolded chains start apart: their centres are pushed out from the
  // assembly centre far enough that neighbouring chains do not overlap.
  let separate = 0;
  if (multiChain) {
    let closest = Infinity;
    chainIds.forEach((first, a) => chainIds.slice(a + 1).forEach((second) => {
      const [p, q] = [chainCentre.get(first), chainCentre.get(second)];
      closest = Math.min(closest, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    }));
    separate = Math.min(4, Math.max(FOLD_TIMING.chainSeparation, FOLD_TIMING.chainGap / Math.max(1, closest) - 1));
  }
  // Chains closest to the assembly centre dock first and the rest add on in
  // turn, like a fibril growing on its template; a dimer docks together.
  const chainDistance = new Map(chainIds.map((chainId) => {
    const c = chainCentre.get(chainId);
    return [chainId, Math.hypot(c[0] - globalCentre[0], c[1] - globalCentre[1], c[2] - globalCentre[2])];
  }));
  const distances = [...new Set([...chainDistance.values()].map((value) => value.toFixed(1)))].sort((a, b) => a - b);
  const chainDock = new Map(chainIds.map((chainId) => {
    const level = distances.length > 1 ? distances.indexOf(chainDistance.get(chainId).toFixed(1)) / (distances.length - 1) : 0;
    const [start, end] = FOLD_TIMING.chainDock;
    const stagger = chainIds.length > 2 ? FOLD_TIMING.chainStagger : 0;
    const onset = start + stagger * level;
    return [chainId, [onset, Math.min(0.9, onset + (end - start) - stagger)]];
  }));
  pieces.forEach((piece) => {
    const members = Array.from({ length: piece.end - piece.start + 1 }, (_, k) => piece.start + k);
    const centre = centroid(native, members);
    const extent = Math.max(...members.map((i) => Math.hypot(
      native[3 * i] - centre[0], native[3 * i + 1] - centre[1], native[3 * i + 2] - centre[2],
    )));
    const bonds = members.slice(0, -1).map((i) => bondLength[i]);
    const coil = generateCoil(bonds, members.length, extent * 1.3 + 5, random);
    const local = members.map((_, k) => k);
    const nativeLocal = new Float64Array(members.length * 3);
    members.forEach((i, k) => {
      nativeLocal[3 * k] = native[3 * i]; nativeLocal[3 * k + 1] = native[3 * i + 1]; nativeLocal[3 * k + 2] = native[3 * i + 2];
    });
    // Orient the coil like the native chain so the motion is as direct as possible.
    const fit = bestFitRotation(coil, nativeLocal, local);
    const chain = chainCentre.get(piece.chainId);
    const target = [
      fit.toCentre[0] + separate * (chain[0] - globalCentre[0]),
      fit.toCentre[1] + separate * (chain[1] - globalCentre[1]),
      fit.toCentre[2] + separate * (chain[2] - globalCentre[2]),
    ];
    members.forEach((i, k) => {
      rotate(fit.quaternion,
        coil[3 * k] - fit.fromCentre[0], coil[3 * k + 1] - fit.fromCentre[1], coil[3 * k + 2] - fit.fromCentre[2],
        unfolded, 3 * i);
      unfolded[3 * i] += target[0]; unfolded[3 * i + 1] += target[1]; unfolded[3 * i + 2] += target[2];
    });
  });

  // How much further the unfolded chain reaches than the folded one, so the
  // camera can pull back a little while the chain is spread out.
  const reach = (array) => {
    let largest = 0;
    for (let i = 0; i < n; i += 1) {
      largest = Math.max(largest, Math.hypot(
        array[3 * i] - globalCentre[0], array[3 * i + 1] - globalCentre[1], array[3 * i + 2] - globalCentre[2],
      ));
    }
    return largest;
  };
  const envelopeRatio = n ? Math.max(1, reach(unfolded) / Math.max(1e-6, reach(native))) : 1;

  // ---- native contacts for Q
  const contacts = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (pieceOf[i] === pieceOf[j] && j - i < 4) continue;
      const d = distance(native, i, j);
      if (d < CONTACT_CUTOFF) contacts.push([i, j, d]);
    }
  }
  const contactScore = (positions) => contacts.reduce((sum, [i, j, d0]) => (
    sum + 1 / (1 + Math.exp(3 * (distance(positions, i, j) - 1.25 * d0)))
  ), 0);
  const nativeContactScore = contactScore(native) || 1;

  const scratch = {
    local: new Float64Array(n), place: new Float64Array(n), segmentPlace: new Float64Array(segments.length),
  };

  function weightsAt(progress) {
    const p = clamp01(progress);
    for (let i = 0; i < n; i += 1) {
      scratch.local[i] = Number.isFinite(localOn[i]) ? smoothstep(localOn[i], localOff[i], p) : 0;
      scratch.place[i] = smoothstep(placeOn[i], placeOff[i], p);
    }
    segments.forEach((segment, s) => {
      scratch.segmentPlace[s] = smoothstep(segment.placeOn, segment.placeOff, p);
      segment.members.forEach((i) => { scratch.place[i] = scratch.segmentPlace[s]; });
    });
    return scratch;
  }

  /** Per-residue foldedness 0–1, keyed by residue key, for the sequence strip. */
  function foldednessAt(progress) {
    const p = clamp01(progress);
    const { local, place } = weightsAt(p);
    const settle = smoothstep(...FOLD_TIMING.settle, p);
    const result = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      const value = segmentOf[i] >= 0 ? 0.6 * local[i] + 0.4 * place[i] : place[i];
      result[i] = p >= 1 ? 1 : p <= 0 ? 0 : value + (1 - value) * settle;
    }
    return result;
  }

  // Scratch buffers for the clash grid, reused across frames so relaxing a
  // large protein does not allocate on every animation tick.
  let tableSize = 1;
  while (tableSize < 2 * n) tableSize *= 2;
  const cellHead = new Int32Array(tableSize);
  const cellNext = new Int32Array(n);
  const cellX = new Int32Array(n);
  const cellY = new Int32Array(n);
  const cellZ = new Int32Array(n);
  const inverseMass = new Float64Array(n);
  const hashCell = (x, y, z) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (tableSize - 1);

  function pushApart(positions, i, j, stiffness) {
    const ex = positions[3 * j] - positions[3 * i];
    const ey = positions[3 * j + 1] - positions[3 * i + 1];
    const ez = positions[3 * j + 2] - positions[3 * i + 2];
    const squared = ex * ex + ey * ey + ez * ez;
    if (squared >= CLASH_DISTANCE * CLASH_DISTANCE || squared < 1e-12) return;
    const d = Math.sqrt(squared);
    const total = inverseMass[i] + inverseMass[j];
    // Fade the push out for near-coincident pairs: their separation direction
    // flips as two straight-line paths cross, and a full push there would
    // make residues jump from one frame to the next.
    const fade = d >= CLASH_FADE ? 1 : (d / CLASH_FADE) ** 2 * (3 - 2 * d / CLASH_FADE);
    const push = ((CLASH_DISTANCE - d) / d) * stiffness * 0.8 * fade / total;
    positions[3 * i] -= ex * push * inverseMass[i];
    positions[3 * i + 1] -= ey * push * inverseMass[i];
    positions[3 * i + 2] -= ez * push * inverseMass[i];
    positions[3 * j] += ex * push * inverseMass[j];
    positions[3 * j + 1] += ey * push * inverseMass[j];
    positions[3 * j + 2] += ez * push * inverseMass[j];
  }

  function resolveClashes(positions, stiffness) {
    const cell = CLASH_DISTANCE;
    cellHead.fill(-1);
    // Insert in descending order so each bucket lists residues ascending.
    for (let i = n - 1; i >= 0; i -= 1) {
      const x = Math.floor(positions[3 * i] / cell);
      const y = Math.floor(positions[3 * i + 1] / cell);
      const z = Math.floor(positions[3 * i + 2] / cell);
      cellX[i] = x; cellY[i] = y; cellZ[i] = z;
      const slot = hashCell(x, y, z);
      cellNext[i] = cellHead[slot];
      cellHead[slot] = i;
    }
    for (let i = 0; i < n; i += 1) {
      const cx = cellX[i];
      const cy = cellY[i];
      const cz = cellZ[i];
      for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) for (let dz = -1; dz <= 1; dz += 1) {
        const x = cx + dx;
        const y = cy + dy;
        const z = cz + dz;
        for (let j = cellHead[hashCell(x, y, z)]; j >= 0; j = cellNext[j]) {
          // Different cells can share a hash slot; skip residues from them.
          if (j <= i || cellX[j] !== x || cellY[j] !== y || cellZ[j] !== z) continue;
          if (pieceOf[i] === pieceOf[j] && j - i < 3) continue;
          pushApart(positions, i, j, stiffness);
        }
      }
    }
  }

  function relaxBonds(positions, stiffness, rigidity, iterations) {
    if (stiffness <= 0) return;
    for (let i = 0; i < n; i += 1) inverseMass[i] = 1 - 0.7 * rigidity[i];
    for (let iteration = 0; iteration < iterations; iteration += 1) satisfyBonds(positions, stiffness);
  }

  function satisfyBonds(positions, stiffness) {
    for (let i = 0; i < n - 1; i += 1) {
      const target = bondLength[i];
      if (!target) continue;
      const j = i + 1;
      const dx = positions[3 * j] - positions[3 * i];
      const dy = positions[3 * j + 1] - positions[3 * i + 1];
      const dz = positions[3 * j + 2] - positions[3 * i + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      const total = inverseMass[i] + inverseMass[j];
      const correction = ((d - target) / d) * stiffness / total;
      positions[3 * i] += dx * correction * inverseMass[i];
      positions[3 * i + 1] += dy * correction * inverseMass[i];
      positions[3 * i + 2] += dz * correction * inverseMass[i];
      positions[3 * j] -= dx * correction * inverseMass[j];
      positions[3 * j + 1] -= dy * correction * inverseMass[j];
      positions[3 * j + 2] -= dz * correction * inverseMass[j];
    }
  }

  function relax(positions, stiffness, rigidity) {
    if (stiffness <= 0) return;
    for (let i = 0; i < n; i += 1) inverseMass[i] = 1 - 0.7 * rigidity[i];
    for (let iteration = 0; iteration < RELAX_ITERATIONS; iteration += 1) {
      satisfyBonds(positions, stiffness);
      if (iteration % 2 === 0) resolveClashes(positions, stiffness);
    }
  }

  // The pathway before any relaxation: formed elements, rigid-body moves and
  // loop interpolation, plus how stiff each residue is at this moment.
  function rawAt(p) {
    const { local, place, segmentPlace } = weightsAt(p);

    // Stage 2: local structure forms in place along the coil.
    const formed = unfolded.slice();
    segments.forEach((segment) => {
      if (!segment.members.some((i) => local[i] > 0)) return;
      const fit = bestFitRotation(native, unfolded, segment.members);
      segment.members.forEach((i) => {
        const offset = 3 * i;
        const fitted = [0, 0, 0];
        rotate(fit.quaternion,
          native[offset] - fit.fromCentre[0], native[offset + 1] - fit.fromCentre[1], native[offset + 2] - fit.fromCentre[2],
          fitted, 0);
        for (let axis = 0; axis < 3; axis += 1) {
          const value = fitted[axis] + fit.toCentre[axis];
          formed[offset + axis] += (value - formed[offset + axis]) * local[i];
        }
      });
    });

    // Target: an expanded native-topology globule that tightens over time,
    // with separate chains drifting together.
    const globule = FOLD_TIMING.globuleExpansion * (1 - smoothstep(...FOLD_TIMING.globuleEnd, p));
    const association = new Map(chainIds.map((chainId) => [
      chainId, separate * (1 - smoothstep(...chainDock.get(chainId), p)),
    ]));
    const target = new Float64Array(n * 3);
    for (let i = 0; i < n; i += 1) {
      const chain = chainCentre.get(residues[i].chainId);
      const anchor = segmentOf[i] >= 0 ? segments[segmentOf[i]].centre : [native[3 * i], native[3 * i + 1], native[3 * i + 2]];
      for (let axis = 0; axis < 3; axis += 1) {
        target[3 * i + axis] = native[3 * i + axis]
          + globule * (anchor[axis] - chain[axis])
          + association.get(residues[i].chainId) * (chain[axis] - globalCentre[axis]);
      }
    }

    // Stages 3–4: formed elements move as rigid bodies; loops follow.
    const positions = formed.slice();
    for (let i = 0; i < n; i += 1) {
      if (segmentOf[i] >= 0) continue;
      for (let axis = 0; axis < 3; axis += 1) {
        positions[3 * i + axis] += (target[3 * i + axis] - formed[3 * i + axis]) * place[i];
      }
    }
    segments.forEach((segment, s) => {
      const weight = segmentPlace[s];
      if (weight <= 0) return;
      const fit = bestFitRotation(formed, target, segment.members);
      const partial = slerpFromIdentity(fit.quaternion, weight);
      segment.members.forEach((i) => {
        const offset = 3 * i;
        rotate(partial,
          formed[offset] - fit.fromCentre[0], formed[offset + 1] - fit.fromCentre[1], formed[offset + 2] - fit.fromCentre[2],
          positions, offset);
        for (let axis = 0; axis < 3; axis += 1) {
          positions[offset + axis] += fit.fromCentre[axis] + (fit.toCentre[axis] - fit.fromCentre[axis]) * weight;
        }
      });
    });

    // Stage 5: settle exactly onto the experimental coordinates.
    const settle = smoothstep(...FOLD_TIMING.settle, p);
    if (settle > 0) {
      for (let k = 0; k < positions.length; k += 1) positions[k] += (target[k] - positions[k]) * settle;
    }

    const rigidity = new Float64Array(n);
    const looseness = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      rigidity[i] = segmentOf[i] >= 0 ? local[i] : place[i] * 0.5;
      looseness[i] = Math.max(0, 1 - Math.max(rigidity[i], place[i]));
    }
    return { positions, rigidity, looseness, settle };
  }

  // Relaxing (bonds plus clash pushes) is not smooth in progress: when two
  // interpolated paths pass close by, the push swings round within a frame
  // or two. So the relaxation is solved at fixed keyframes and its
  // correction blended between them, which keeps every residue moving
  // smoothly while still removing clashes and stretched bonds.
  const correctionCache = new Map();
  function correctionAt(key) {
    if (correctionCache.has(key)) return correctionCache.get(key);
    const p = Math.min(1, key * RELAX_KEY_STEP);
    let correction = null;
    if (p < 1) {
      const raw = rawAt(p);
      const relaxed = raw.positions.slice();
      relax(relaxed, 1 - raw.settle, raw.rigidity);
      correction = new Float64Array(relaxed.length);
      for (let k = 0; k < relaxed.length; k += 1) correction[k] = relaxed[k] - raw.positions[k];
    }
    if (correctionCache.size >= 24) correctionCache.delete(correctionCache.keys().next().value);
    correctionCache.set(key, correction);
    return correction;
  }

  /**
   * Cα positions (flat x,y,z array) at `progress` 0–1. `options.time` (seconds)
   * adds small thermal motion to the parts that are not yet folded;
   * `options.relax: false` returns the unrelaxed path (for diagnostics).
   */
  function positionsAt(progress, options = {}) {
    const p = clamp01(progress);
    if (p >= 1) return native.slice();
    if (n === 0) return new Float64Array(0);
    const { positions, rigidity, looseness, settle } = rawAt(p);
    const stiffness = 1 - settle;

    if (options.relax !== false && stiffness > 0) {
      const key = Math.floor(p / RELAX_KEY_STEP);
      const t = smoothstep(0, 1, p / RELAX_KEY_STEP - key);
      const before = correctionAt(key);
      const after = correctionAt(key + 1);
      for (let k = 0; k < positions.length; k += 1) {
        positions[k] += (before ? before[k] : 0) * (1 - t) + (after ? after[k] : 0) * t;
      }
    }

    if (Number.isFinite(options.time) && options.thermal !== 0) {
      const amplitude = (options.thermal ?? 0.7) * stiffness;
      const time = options.time;
      for (let i = 0; i < n; i += 1) {
        if (looseness[i] <= 0) continue;
        const phase = i * 0.61 + (seed % 97);
        positions[3 * i] += amplitude * looseness[i] * Math.sin(1.7 * time + phase);
        positions[3 * i + 1] += amplitude * looseness[i] * Math.sin(2.3 * time + phase * 1.3 + 1.1);
        positions[3 * i + 2] += amplitude * looseness[i] * Math.sin(1.9 * time + phase * 0.7 + 2.3);
      }
    }

    // A light bond-only pass mops up what blending and jiggling leave behind;
    // it is smooth in progress, unlike the clash pushes.
    if (options.relax !== false) relaxBonds(positions, stiffness, rigidity, 4);
    return positions;
  }

  function metricsFor(positions) {
    if (!n) return { rmsd: 0, radiusOfGyration: 0, nativeRadiusOfGyration: 0, nativeContacts: 1 };
    const fit = bestFitRotation(positions, native, all);
    let squared = 0;
    const moved = [0, 0, 0];
    for (let i = 0; i < n; i += 1) {
      rotate(fit.quaternion,
        positions[3 * i] - fit.fromCentre[0], positions[3 * i + 1] - fit.fromCentre[1], positions[3 * i + 2] - fit.fromCentre[2],
        moved, 0);
      squared += (moved[0] + fit.toCentre[0] - native[3 * i]) ** 2
        + (moved[1] + fit.toCentre[1] - native[3 * i + 1]) ** 2
        + (moved[2] + fit.toCentre[2] - native[3 * i + 2]) ** 2;
    }
    const radius = (array) => {
      const c = centroid(array, all);
      let sum = 0;
      for (let i = 0; i < n; i += 1) sum += (array[3 * i] - c[0]) ** 2 + (array[3 * i + 1] - c[1]) ** 2 + (array[3 * i + 2] - c[2]) ** 2;
      return Math.sqrt(sum / n);
    };
    return {
      rmsd: Math.sqrt(squared / n),
      radiusOfGyration: radius(positions),
      nativeRadiusOfGyration: radius(native),
      nativeContacts: Math.min(1, contactScore(positions) / nativeContactScore),
    };
  }

  /** How far each residue's own helix/strand has formed (1 for loops). */
  function formationAt(progress) {
    const p = clamp01(progress);
    const { local } = weightsAt(p);
    return Float64Array.from(local, (value, i) => (segmentOf[i] >= 0 && p < 1 ? value : 1));
  }

  const metricCache = new Map();
  function metricsAt(progress) {
    const p = Math.round(clamp01(progress) * 1000) / 1000;
    if (metricCache.has(p)) return metricCache.get(p);
    const metrics = metricsFor(positionsAt(p));
    const { local } = weightsAt(p);
    const secondaryResidues = segments.flatMap((segment) => segment.members);
    metrics.secondaryFormed = p >= 1 ? 1 : secondaryResidues.length
      ? secondaryResidues.reduce((sum, i) => sum + local[i], 0) / secondaryResidues.length
      : metrics.nativeContacts;
    if (metricCache.size > 400) metricCache.clear();
    metricCache.set(p, metrics);
    return metrics;
  }

  return {
    residues,
    count: n,
    native,
    unfolded,
    segments,
    bondLength,
    pieceOf,
    positionsAt,
    foldednessAt,
    formationAt,
    metricsAt,
    metricsFor,
    contactCount: contacts.length,
    envelopeRatio,
    /** Extra camera distance at `progress`: 1 when folded, larger when spread out. */
    viewScaleAt(progress) {
      const spread = 1 - smoothstep(0.3, 0.8, clamp01(progress));
      return 1 + (Math.min(1.45, envelopeRatio) - 1) * spread;
    },
  };
}

const pathwayCache = new WeakMap();

export function foldPathwayFor(structure) {
  if (!structure) return null;
  if (!pathwayCache.has(structure)) pathwayCache.set(structure, createFoldPathway(structure));
  return pathwayCache.get(structure);
}

// ------------------------------------------------------- moving whole atoms

/** A copy of `structure` whose atom coordinates can be moved freely. */
export function cloneStructureForMotion(structure) {
  const atomCopies = new Map();
  const atoms = structure.atoms.map((atom) => {
    const copy = { ...atom };
    atomCopies.set(atom, copy);
    return copy;
  });
  const residues = structure.residues.map((residue) => {
    const residueAtoms = residue.atoms.map((atom) => atomCopies.get(atom) ?? { ...atom });
    const atomByName = Object.create(null);
    residueAtoms.forEach((atom) => { atomByName[atom.name] = atom; });
    return {
      ...residue,
      atoms: residueAtoms,
      atomByName,
      ca: atomByName.CA || null,
      n: atomByName.N || null,
      c: atomByName.C || null,
      o: atomByName.O || null,
      cb: atomByName.CB || null,
    };
  });
  return { ...structure, atoms, residues, nativeStructure: structure };
}

function frameAt(array, a, b, c, out) {
  const ux = array[3 * c] - array[3 * b]; const uy = array[3 * c + 1] - array[3 * b + 1]; const uz = array[3 * c + 2] - array[3 * b + 2];
  const vx = array[3 * a] - array[3 * b]; const vy = array[3 * a + 1] - array[3 * b + 1]; const vz = array[3 * a + 2] - array[3 * b + 2];
  let e1 = [ux - vx, uy - vy, uz - vz];
  let length = Math.hypot(...e1);
  if (length < 1e-6) return false;
  e1 = e1.map((value) => value / length);
  let e2 = [ux + vx, uy + vy, uz + vz];
  const along = e2[0] * e1[0] + e2[1] * e1[1] + e2[2] * e1[2];
  e2 = [e2[0] - along * e1[0], e2[1] - along * e1[1], e2[2] - along * e1[2]];
  length = Math.hypot(...e2);
  if (length < 1e-6) return false;
  e2 = e2.map((value) => value / length);
  const e3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  out.set([...e1, ...e2, ...e3]);
  return true;
}

/**
 * Moves every atom of `working` so that each residue follows its Cα in
 * `positions`, keeping the residue's native geometry relative to its local
 * backbone frame (side chains turn with the chain instead of trailing behind).
 */
export function poseStructure(pathway, positions, working) {
  const { residues, pieceOf, count } = pathway;
  const native = pathway.native;
  const rotations = new Array(count).fill(null);
  const current = new Float64Array(9);
  const reference = new Float64Array(9);
  for (let i = 0; i < count; i += 1) {
    const previous = i > 0 && pieceOf[i - 1] === pieceOf[i] ? i - 1 : null;
    const next = i < count - 1 && pieceOf[i + 1] === pieceOf[i] ? i + 1 : null;
    if (previous === null || next === null) continue;
    if (!frameAt(positions, previous, i, next, current) || !frameAt(native, previous, i, next, reference)) continue;
    // R = Fcurrent · Freferenceᵀ (frames stored as rows e1, e2, e3).
    const rotation = new Float64Array(9);
    for (let r = 0; r < 3; r += 1) {
      for (let c = 0; c < 3; c += 1) {
        rotation[3 * r + c] = current[r] * reference[c] + current[3 + r] * reference[3 + c] + current[6 + r] * reference[6 + c];
      }
    }
    rotations[i] = rotation;
  }
  for (let i = 0; i < count; i += 1) {
    if (rotations[i]) continue;
    rotations[i] = (i > 0 && pieceOf[i - 1] === pieceOf[i] && rotations[i - 1])
      || (i < count - 1 && pieceOf[i + 1] === pieceOf[i] && rotations[i + 1])
      || null;
  }
  let lastShift = [0, 0, 0];
  let cursor = 0;
  working.residues.forEach((residue, residueIndex) => {
    const nativeResidue = working.nativeStructure.residues[residueIndex];
    const i = residues[cursor]?.index === residue.index ? cursor : -1;
    if (i < 0) {
      residue.atoms.forEach((atom, k) => {
        const source = nativeResidue.atoms[k];
        atom.x = source.x + lastShift[0]; atom.y = source.y + lastShift[1]; atom.z = source.z + lastShift[2];
      });
      return;
    }
    cursor += 1;
    const cx = native[3 * i]; const cy = native[3 * i + 1]; const cz = native[3 * i + 2];
    const px = positions[3 * i]; const py = positions[3 * i + 1]; const pz = positions[3 * i + 2];
    const rotation = rotations[i];
    residue.atoms.forEach((atom, k) => {
      const source = nativeResidue.atoms[k];
      const dx = source.x - cx; const dy = source.y - cy; const dz = source.z - cz;
      if (rotation) {
        atom.x = px + rotation[0] * dx + rotation[1] * dy + rotation[2] * dz;
        atom.y = py + rotation[3] * dx + rotation[4] * dy + rotation[5] * dz;
        atom.z = pz + rotation[6] * dx + rotation[7] * dy + rotation[8] * dz;
      } else {
        atom.x = px + dx; atom.y = py + dy; atom.z = pz + dz;
      }
    });
    lastShift = [px - cx, py - cy, pz - cz];
  });
  return working;
}

export function restoreNativePose(working) {
  working.residues.forEach((residue, residueIndex) => {
    const nativeResidue = working.nativeStructure.residues[residueIndex];
    residue.atoms.forEach((atom, k) => {
      const source = nativeResidue.atoms[k];
      atom.x = source.x; atom.y = source.y; atom.z = source.z;
    });
  });
  return working;
}
