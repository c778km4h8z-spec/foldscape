/**
 * Catalogue entry for a protein translated from the user's DNA.
 *
 * The built-in proteins carry hand-picked teaching numbers for the Live
 * read-outs. For a new sequence we only know its length and composition, so
 * the same read-outs are scaled from those. They are rough teaching
 * estimates, like the built-in values, not calculations on the structure.
 */

const CHARGED_POSITIVE = new Set(['K', 'R', 'H']);
const CHARGED_NEGATIVE = new Set(['D', 'E']);

function count(sequence, predicate) {
  return [...sequence].filter(predicate).length;
}

export function customProteinProfile(sequence, { id, predicted = false } = {}) {
  const length = sequence.length;
  const positive = count(sequence, (letter) => CHARGED_POSITIVE.has(letter));
  const negative = count(sequence, (letter) => CHARGED_NEGATIVE.has(letter));

  return {
    id,
    name: predicted ? 'Your DNA · predicted fold' : 'Your DNA · sequence only',
    length,
    tag: predicted ? 'ESMFold' : 'Sequence',
    topic: 'translated from your DNA',
    // Radius of gyration of compact globular proteins scales ≈ 2.2·N^0.38 Å.
    radius: Number((2.2 * length ** 0.38).toFixed(1)),
    // Accessible surface ≈ 6.3·M^0.73 Å² with M ≈ 110 Da per residue.
    surface: Math.round(6.3 * (110 * length) ** 0.73),
    // Ratios in line with the built-in catalogue (about 0.75 H-bonds and
    // 2.5–3.4 contacts per residue).
    hBonds: Math.round(length * 0.74),
    contacts: Math.round(length * 2.9),
    salts: Math.max(0, Math.round(Math.min(positive, negative) * 0.35)),
    disulfides: 0,
    energy: Number((-0.06 * length).toFixed(1)),
    melt: 340,
    accent: '#b46bd6',
    accentSoft: '#f4e6fb',
    custom: true,
    // The built-in "Native State" text says every atom sits where the
    // experiment found it. Nothing here comes from an experiment.
    stageDescriptions: {
      5: predicted
        ? 'The chain settles into the shape ESMFold predicted. This is a computer model, not an experimental structure. 这是 ESMFold 预测的模型，不是实验测得的结构。'
        : 'No 3D structure is available for this sequence, so there is no folded shape to show. 这条序列没有三维结构，无法显示折叠后的形状。',
    },
  };
}
