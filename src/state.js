export const initialState = Object.freeze({
  proteinId: '1UBI',
  theme: 'light',
  mode: 'fold',
  leftTab: 'stages',
  rightTab: 'live',
  stage: 100,
  representation: 'cartoon',
  colourMode: 'secondary',
  temperature: 300,
  cameraPreset: 'front',
  showBonds: false,
  showAnnotations: true,
  autoRotate: false,
  hoveredResidueKey: null,
  selectedResidueKey: 'A:10:',
  playing: false,
  speed: 1,
});

let state = { ...initialState };
const listeners = new Set();

export function getState() {
  return { ...state };
}

export function setState(patch) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener(getState()));
  return getState();
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetState() {
  state = { ...initialState };
  listeners.forEach((listener) => listener(getState()));
}
