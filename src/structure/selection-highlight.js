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
