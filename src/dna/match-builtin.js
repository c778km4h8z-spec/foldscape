/**
 * Decide whether a translated protein is one of the built-in structures.
 *
 * A PDB chain often lacks a few residues at its ends (unresolved, tags,
 * initiator Met), so besides an exact match we accept one sequence containing
 * the other when the shorter one covers at least `minCoverage` of the longer.
 */

export function compareSequences(query, reference, minCoverage = 0.9) {
  if (!query || !reference) return null;
  if (query === reference) return { kind: 'exact', coverage: 1 };
  const [shorter, longer] = query.length <= reference.length ? [query, reference] : [reference, query];
  const coverage = shorter.length / longer.length;
  if (coverage >= minCoverage && longer.includes(shorter)) return { kind: 'contained', coverage };
  return null;
}

/**
 * @param {string} protein translated one-letter sequence
 * @param {Array<{ id: string, name?: string, sequences: string[] }>} candidates
 *   one entry per built-in protein; `sequences` holds one sequence per chain.
 * @returns {{ id: string, name?: string, kind: string, coverage: number } | null}
 */
export function matchBuiltInProtein(protein, candidates, minCoverage = 0.9) {
  let best = null;
  candidates.forEach((candidate) => {
    candidate.sequences.forEach((sequence) => {
      const match = compareSequences(protein, sequence, minCoverage);
      if (match && (!best || match.coverage > best.coverage)) {
        best = { id: candidate.id, name: candidate.name, ...match };
      }
    });
  });
  return best;
}

/** One sequence per chain of a parsed structure, in chain order. */
export function chainSequences(structure) {
  const byChain = new Map();
  (structure?.residues ?? []).forEach((residue) => {
    byChain.set(residue.chainId, (byChain.get(residue.chainId) ?? '') + residue.oneLetter);
  });
  return [...byChain.values()];
}
