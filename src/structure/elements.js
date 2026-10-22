export const STRUCTURE_ELEMENT_STYLES = Object.freeze({
  H: Object.freeze({ type: 'H', name: 'α-Helix', colour: '#f35f62' }),
  E: Object.freeze({ type: 'E', name: 'β-Sheet', colour: '#3d79ef' }),
  G: Object.freeze({ type: 'G', name: '3₁₀-Helix', colour: '#f58d72' }),
  I: Object.freeze({ type: 'I', name: 'π-Helix', colour: '#9866d8' }),
  C: Object.freeze({ type: 'C', name: 'Loop', colour: '#34bea7' }),
});

const DISPLAY_ORDER = ['H', 'E', 'G', 'I', 'C'];

export function structureElements(structure) {
  const total = structure?.residues?.length ?? 0;
  if (!total) return [];
  const counts = Object.fromEntries(DISPLAY_ORDER.map((type) => [type, 0]));
  structure.residues.forEach((residue) => {
    const type = DISPLAY_ORDER.includes(residue.secondary) ? residue.secondary : 'C';
    counts[type] += 1;
  });

  return DISPLAY_ORDER
    .filter((type) => counts[type] > 0)
    .map((type) => ({
      ...STRUCTURE_ELEMENT_STYLES[type],
      count: counts[type],
      percentage: Math.round(counts[type] / total * 100),
    }));
}
