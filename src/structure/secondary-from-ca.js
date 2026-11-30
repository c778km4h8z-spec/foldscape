/**
 * Approximate secondary structure from Cα positions only.
 *
 * Predicted models (e.g. from ESMFold) carry no HELIX/SHEET records, so every
 * residue would otherwise show as Loop. This is a simple geometric estimate,
 * not DSSP: helices are found from the i→i+3 / i→i+4 Cα distances of a
 * helical turn, strands from an extended local backbone that also sits next
 * to another stretch of chain (a paired strand).
 */

const HELIX_D3 = [4.8, 5.6];
const HELIX_D4 = [5.8, 6.6];
const STRAND_D2_MIN = 6.0;
const STRAND_PAIR_MAX = 5.6;
const MIN_HELIX_RUN = 4;
const MIN_STRAND_RUN = 3;

function distance(first, second) {
  return Math.hypot(first.x - second.x, first.y - second.y, first.z - second.z);
}

function within(value, [low, high]) {
  return value >= low && value <= high;
}

function dropShortRuns(labels, type, minimum) {
  let start = 0;
  for (let index = 0; index <= labels.length; index += 1) {
    if (index < labels.length && labels[index] === type) continue;
    if (index - start < minimum) for (let k = start; k < index; k += 1) if (labels[k] === type) labels[k] = 'C';
    start = index + 1;
  }
  return labels;
}

/**
 * @param {Array<{ x: number, y: number, z: number } | null>} cas Cα per residue,
 *   in chain order (null for a residue without a Cα).
 * @returns {string[]} one of 'H', 'E', 'C' per residue.
 */
export function assignSecondaryFromCa(cas) {
  const count = cas.length;
  const labels = new Array(count).fill('C');

  for (let i = 0; i + 4 < count; i += 1) {
    const window = cas.slice(i, i + 5);
    if (window.some((atom) => !atom)) continue;
    if (within(distance(cas[i], cas[i + 3]), HELIX_D3) && within(distance(cas[i], cas[i + 4]), HELIX_D4)) {
      for (let k = i; k <= i + 4; k += 1) labels[k] = 'H';
    }
  }
  dropShortRuns(labels, 'H', MIN_HELIX_RUN);

  for (let i = 1; i + 1 < count; i += 1) {
    if (labels[i] !== 'C' || !cas[i - 1] || !cas[i] || !cas[i + 1]) continue;
    if (distance(cas[i - 1], cas[i + 1]) < STRAND_D2_MIN) continue;
    let paired = false;
    for (let j = 0; j < count && !paired; j += 1) {
      if (Math.abs(i - j) <= 3 || !cas[j]) continue;
      paired = distance(cas[i], cas[j]) <= STRAND_PAIR_MAX;
    }
    if (paired) labels[i] = 'E';
  }
  return dropShortRuns(labels, 'E', MIN_STRAND_RUN);
}

/** Fill `residue.secondary` for a parsed structure that has no HELIX/SHEET records. */
export function applyEstimatedSecondary(structure) {
  const labels = assignSecondaryFromCa(structure.residues.map((residue) => residue.ca));
  structure.residues.forEach((residue, index) => {
    residue.secondary = labels[index];
  });
  return structure;
}
