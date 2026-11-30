/**
 * DNA → mRNA → protein, using the standard genetic code.
 *
 * 中心法则的教学版实现：DNA 转录成 mRNA（T → U），再从第一个起始密码子 AUG
 * 开始每三个碱基翻译成一个氨基酸，遇到终止密码子停止。
 */

const BASES = 'UCAG';
// Standard genetic code, codons ordered UUU, UUC, UUA, UUG, UCU, ... GGG.
const AMINO_ACIDS = 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG';

export const CODON_TABLE = Object.freeze(Object.fromEntries(
  [...AMINO_ACIDS].map((aminoAcid, index) => {
    const codon = BASES[Math.floor(index / 16)] + BASES[Math.floor(index / 4) % 4] + BASES[index % 4];
    return [codon, aminoAcid];
  }),
));

export const START_CODON = 'AUG';
export const STOP = '*';

/**
 * Clean user input: drop FASTA header lines, whitespace and digits, uppercase.
 * Accepts DNA (ACGT) or RNA (ACGU).
 */
export function normalizeNucleotides(raw) {
  return String(raw ?? '')
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('>'))
    .join('')
    .replace(/[\s\d]/g, '')
    .toUpperCase();
}

/** Return [{ position (1-based), character }] for every character that is not A/C/G/T/U. */
export function invalidNucleotides(sequence) {
  const problems = [];
  [...sequence].forEach((character, index) => {
    if (!'ACGTU'.includes(character)) problems.push({ position: index + 1, character });
  });
  return problems;
}

/** DNA coding strand → mRNA (T becomes U). RNA input passes through unchanged. */
export function transcribe(dna) {
  return dna.replaceAll('T', 'U');
}

/**
 * Translate a DNA or RNA sequence.
 *
 * Reads from the first AUG to the first in-frame stop codon. If there is no
 * AUG, it reads from the first base instead and says so in `startFound`.
 *
 * @returns {{ dna: string, mrna: string, protein: string, startIndex: number,
 *   startFound: boolean, stopCodon: string|null, trailingBases: number }}
 * @throws {Error} for empty input, invalid characters, or no complete codon.
 */
export function translateDna(raw) {
  const dna = normalizeNucleotides(raw);
  if (!dna) throw new Error('Paste a DNA sequence first. / 请先输入 DNA 序列。');
  const problems = invalidNucleotides(dna);
  if (problems.length) {
    const shown = problems.slice(0, 5).map(({ position, character }) => `"${character}" at ${position}`).join(', ');
    const more = problems.length > 5 ? ` (+${problems.length - 5} more)` : '';
    throw new Error(`Only A, C, G, T or U are allowed: ${shown}${more}. / 只能包含 A、C、G、T 或 U。`);
  }

  const mrna = transcribe(dna);
  const startAt = mrna.indexOf(START_CODON);
  const startFound = startAt >= 0;
  const startIndex = startFound ? startAt : 0;

  let protein = '';
  let stopCodon = null;
  let index = startIndex;
  for (; index + 3 <= mrna.length; index += 3) {
    const codon = mrna.slice(index, index + 3);
    const aminoAcid = CODON_TABLE[codon];
    if (aminoAcid === STOP) {
      stopCodon = codon;
      index += 3;
      break;
    }
    protein += aminoAcid;
  }

  if (!protein) {
    throw new Error(stopCodon
      ? 'The reading frame stops immediately; no amino acids were produced. / 一开始就遇到终止密码子。'
      : 'The sequence is shorter than one codon (3 bases). / 序列不足一个密码子。');
  }

  return {
    dna,
    mrna,
    protein,
    startIndex,
    startFound,
    stopCodon,
    trailingBases: stopCodon ? 0 : (mrna.length - startIndex) % 3,
  };
}
