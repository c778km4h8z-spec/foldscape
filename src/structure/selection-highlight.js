export const SELECTION_TINT = Object.freeze({ r: 1, g: 0.91, b: 0.78 });

export function residueSelectionWeight(residueIndex, selectedIndex, radius = 2.6) {
  if (!Number.isFinite(residueIndex) || !Number.isFinite(selectedIndex)) return 0;
  const distance = Math.abs(residueIndex - selectedIndex);
  if (distance >= radius) return 0;
  const remaining = 1 - distance / radius;
  return remaining * remaining;
}

export function spatialSelectionWeight(distance, radius = 4.6) {
  if (!Number.isFinite(distance) || distance >= radius) return 0;
  const remaining = 1 - Math.max(0, distance) / radius;
  return remaining * remaining;
}

export function mixSelectionTint(baseRed, baseGreen, baseBlue, weight, target = new Float32Array(3)) {
  const amount = Math.max(0, Math.min(1, weight)) * 0.78;
  target[0] = baseRed + (SELECTION_TINT.r - baseRed) * amount;
  target[1] = baseGreen + (SELECTION_TINT.g - baseGreen) * amount;
  target[2] = baseBlue + (SELECTION_TINT.b - baseBlue) * amount;
  return target;
}

/**
 * Colour for a residue that is only partly folded: unfolded parts fade towards
 * a soft grey so the eye follows the structure as it forms.
 */
export function mixFoldTint(baseRed, baseGreen, baseBlue, foldedness, target = new Float32Array(3)) {
  const amount = (1 - Math.max(0, Math.min(1, foldedness))) * 0.62;
  const luminance = 0.2126 * baseRed + 0.7152 * baseGreen + 0.0722 * baseBlue;
  const grey = 0.5 + luminance * 0.38;
  target[0] = baseRed + (grey - baseRed) * amount;
  target[1] = baseGreen + (grey - baseGreen) * amount;
  target[2] = baseBlue + (grey * 1.03 - baseBlue) * amount;
  return target;
}
