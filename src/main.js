import { proteinById, proteins, stageForProgress, stages } from './data/proteins.js';
import { getState, setState, subscribe } from './state.js';
import { estimateResidueFoldedness, foldednessForDisplayResidue } from './folding/residue-foldedness.js';
import { createAnnotationAnchors } from './structure/annotations.js';
import { structureElements } from './structure/elements.js';
import { hasLocalStructure, getLocalStructure } from './structure/local-structures.js';
import { ProteinRenderer } from './structure/ProteinRenderer.js';
import { aminoAcidInfo, residueByKey, residueCode, secondaryLabel } from './structure/residue-data.js';
import { createSequenceView, displayKeyForResidue, isSequenceGap } from './structure/sequence.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let playbackTimer = null;
let proteinRenderer = null;
let sequenceStructure = null;
let sequenceView = null;
let annotationStructure = null;
let annotationAnchors = {};
let activeStructure = null;
let lastRenderedState = null;
const rendererState = {
  proteinId: null,
  representation: null,
  colourMode: null,
  cameraPreset: null,
  visible: null,
  selectionKey: null,
  annotationStructure: null,
};

function updateRendererStatus({ type, message }) {
  const status = $('#rendererStatus');
  if (!status) return;
  status.className = `renderer-status ${type || ''}`;
  $('span', status).textContent = message;
}

function updateStructureError(message = '') {
  const error = $('#structureError');
  if (!error) return;
  $('span', error).textContent = message;
}

function initialiseProteinRenderer() {
  try {
    proteinRenderer = new ProteinRenderer($('#proteinViewport'), {
      onStatus: updateRendererStatus,
      onResidueHover: handleRendererHover,
      onResidueSelect: handleRendererSelect,
      onAnnotationProjection: updateAnnotationProjections,
    });
  } catch (error) {
    console.error('Foldscape could not initialise WebGL.', error);
    $('#viewerStage').classList.add('webgl-fallback');
    updateStructureError('This browser could not start the local WebGL renderer.');
    updateRendererStatus({ type: 'fallback', message: 'WebGL unavailable' });
  }
}

function syncProteinRenderer(state, structure, structureFailure = null) {
  const viewer = $('#viewerStage');
  if (!proteinRenderer) return;

  if (!structure) {
    if (rendererState.proteinId !== state.proteinId) proteinRenderer.setStructure(null);
    rendererState.proteinId = state.proteinId;
    viewer.classList.remove('webgl-ready');
    viewer.classList.add('webgl-fallback');
    updateStructureError(structureFailure?.message || `${state.proteinId} has no valid local PDB structure.`);
    updateRendererStatus({ type: 'fallback', message: `${state.proteinId} structure error` });
    return;
  }

  viewer.classList.remove('webgl-fallback');
  if (rendererState.proteinId !== state.proteinId) {
    updateRendererStatus({ type: 'loading', message: `Parsing ${state.proteinId} locally…` });
    proteinRenderer.setStructure(structure);
    rendererState.proteinId = state.proteinId;
    rendererState.cameraPreset = null;
    rendererState.selectionKey = null;
    rendererState.annotationStructure = null;
  }
  if (rendererState.representation !== state.representation) {
    proteinRenderer.setRepresentation(state.representation);
    rendererState.representation = state.representation;
  }
  if (rendererState.colourMode !== state.colourMode) {
    proteinRenderer.setColourMode(state.colourMode);
    rendererState.colourMode = state.colourMode;
  }
  if (rendererState.cameraPreset !== state.cameraPreset) {
    proteinRenderer.setCameraPreset(state.cameraPreset, true);
    rendererState.cameraPreset = state.cameraPreset;
  }
  const visible = !Boolean(state.structureHidden);
  if (rendererState.visible !== visible) {
    proteinRenderer.setVisible(visible);
    rendererState.visible = visible;
  }
  const selectionKey = state.hoveredResidueKey || state.selectedResidueKey || null;
  if (rendererState.selectionKey !== selectionKey) {
    proteinRenderer.setSelection(selectionKey);
    rendererState.selectionKey = selectionKey;
  }
  if (rendererState.annotationStructure !== structure) {
    proteinRenderer.setAnnotationResidueKeys(Object.fromEntries(
      Object.entries(annotationAnchors)
        .filter(([, annotation]) => annotation?.residueKey)
        .map(([slot, annotation]) => [slot, annotation.residueKey]),
    ));
    rendererState.annotationStructure = structure;
  }
  viewer.classList.add('webgl-ready');
}

function thumbnailMarkup(protein) {
  return `<span class="mini-protein" style="--mini:${protein.accent};--mini-soft:${protein.accentSoft}" aria-hidden="true"><i></i><b></b><em></em></span>`;
}

function renderProteinList(query = '') {
  const term = query.trim().toLowerCase();
  const visible = proteins.filter((protein) => `${protein.name} ${protein.id} ${protein.tag} ${protein.topic}`.toLowerCase().includes(term));
  $('#proteinCount').textContent = visible.length;
  $('#proteinList').innerHTML = visible.map((protein) => `
    <button class="protein-item ${protein.id === getState().proteinId ? 'active' : ''}" data-protein="${protein.id}" type="button">
      ${thumbnailMarkup(protein)}
      <span class="protein-copy"><strong>${protein.name}</strong><small>${protein.id} · ${protein.length} aa</small></span>
      <span class="protein-tag">${protein.tag}</span>
    </button>
  `).join('') || '<p class="empty-state">No matching proteins.</p>';

  $$('[data-protein]').forEach((button) => button.addEventListener('click', () => {
    setState({
      proteinId: button.dataset.protein,
      hoveredResidueKey: null,
      selectedResidueKey: null,
    });
  }));
}

function renderLeftPanel(state, structure) {
  const isStages = state.leftTab === 'stages';
  $('#leftPanelTitle').textContent = isStages ? 'Folding stages' : 'Structural elements';
  if (isStages) {
    const activeStage = stageForProgress(state.stage);
    $('#stageList').innerHTML = stages.map((stage) => `
      <button class="stage-row ${stage.id === activeStage.id ? 'active' : ''}" data-stage="${stage.id}" type="button">
        <span class="stage-number">${stage.id}</span>
        <span class="stage-copy"><strong>${stage.name}</strong><small>${stage.subtitle}</small></span>
        <span class="stage-percent">${stage.marker}%</span>
      </button>
    `).join('');
    $$('[data-stage]').forEach((button) => button.addEventListener('click', () => {
      const stage = stages[Number(button.dataset.stage) - 1];
      setState({ stage: stage.id === 5 ? 100 : stage.marker });
    }));
    return;
  }

  $('#stageList').innerHTML = structureElements(structure).map((element) => `
    <div class="element-row">
      <span class="element-swatch" style="--element:${element.colour}" aria-hidden="true"></span>
      <span class="element-name">${element.name}</span>
      <span class="element-percent">${element.percentage}%</span>
    </div>
  `).join('') || '<p class="empty-state">No resolved structural elements.</p>';
}

function buildSequence(structure) {
  if (sequenceStructure === structure) return;
  sequenceStructure = structure;
  sequenceView = createSequenceView(structure);
  const strip = $('#sequenceStrip');
  strip.innerHTML = sequenceView.displayResidues.map((residue, index, residues) => {
    const info = aminoAcidInfo(residue.oneLetter);
    const gap = isSequenceGap(residues[index - 1], residue);
    return `<button
      class="sequence-residue${gap ? ' sequence-gap' : ''}"
      style="--residue:${info.colour};--folded-percent:100%"
      data-residue-key="${residue.key}"
      title="${info.name} ${residue.resSeq} · Chain ${residue.chainId}"
      aria-label="${info.name} ${residue.resSeq}, Chain ${residue.chainId}"
      type="button"
    ></button>`;
  }).join('');

  $$('[data-residue-key]', strip).forEach((button) => {
    button.addEventListener('pointerenter', () => {
      if (getState().hoveredResidueKey !== button.dataset.residueKey) {
        setState({ hoveredResidueKey: button.dataset.residueKey });
      }
    });
    button.addEventListener('click', () => {
      if (getState().selectedResidueKey !== button.dataset.residueKey) {
        setState({ selectedResidueKey: button.dataset.residueKey });
      }
    });
  });
  strip.onpointerleave = () => {
    if (getState().hoveredResidueKey) setState({ hoveredResidueKey: null });
  };
}

function renderSequence(structure, state) {
  buildSequence(structure);
  const effectiveKey = state.hoveredResidueKey || state.selectedResidueKey;
  const displayKey = displayKeyForResidue(sequenceView, effectiveKey);
  const foldedness = estimateResidueFoldedness(structure, state.stage);

  $$('[data-residue-key]', $('#sequenceStrip')).forEach((button) => {
    button.classList.toggle('hovered', Boolean(state.hoveredResidueKey) && button.dataset.residueKey === displayKey);
    button.classList.toggle('selected', !state.hoveredResidueKey && Boolean(state.selectedResidueKey) && button.dataset.residueKey === displayKey);
    const residueFoldedness = foldednessForDisplayResidue(sequenceView, foldedness, button.dataset.residueKey);
    button.style.setProperty('--folded-percent', `${(residueFoldedness * 100).toFixed(1)}%`);
    button.dataset.folded = Math.round(residueFoldedness * 100);
  });

  const displayResidues = sequenceView?.displayResidues ?? [];
  const residue = residueByKey(structure, effectiveKey) ?? displayResidues[0] ?? null;
  $('#sequenceLength').textContent = `${sequenceView?.assemblyResidueCount ?? 0} aa`;
  $('#sequenceLength').title = sequenceView?.isHomomer
    ? `${sequenceView.assemblyResidueCount} residues in the assembly; representative Chain ${sequenceView.representativeChain} shown below.`
    : `${sequenceView?.assemblyResidueCount ?? 0} resolved residues shown below.`;
  $('#sequenceEnd').textContent = displayResidues.length;

  const preview = $('#residuePreview');
  if (!residue) {
    preview.hidden = true;
    return;
  }
  preview.hidden = false;
  const info = aminoAcidInfo(residue.oneLetter);
  const bFactor = residue.ca?.bFactor ?? residue.atoms[0]?.bFactor ?? 0;
  $('.residue-swatch', preview).textContent = residue.oneLetter;
  $('.residue-swatch', preview).style.background = info.colour;
  $('strong', preview).textContent = `${info.name} ${residue.resSeq}${residue.insertionCode || ''} · Chain ${residue.chainId}`;
  $('small', preview).textContent = `${info.chemistry} · ${secondaryLabel(residue.secondary)} · B-factor ${bFactor.toFixed(1)}`;
}

function renderAnnotations(structure) {
  if (annotationStructure !== structure) {
    annotationStructure = structure;
    annotationAnchors = createAnnotationAnchors(structure);
    $$('[data-annotation-slot]').forEach((card) => {
      const annotation = annotationAnchors[card.dataset.annotationSlot];
      card.hidden = !annotation;
      if (!annotation) return;
      $('h3', card).textContent = annotation.title;
      $('p', card).textContent = annotation.description;
    });
  }
}

function updateAnnotationProjections(projections, viewport) {
  const svg = $('#annotationLines');
  const viewer = $('#viewerStage');
  if (!svg || !viewer || !viewport) return;
  svg.setAttribute('viewBox', `0 0 ${viewport.width} ${viewport.height}`);
  const viewerRect = viewer.getBoundingClientRect();

  Object.entries(annotationAnchors).forEach(([slot, annotation]) => {
    const card = $(`[data-annotation-slot="${slot}"]`);
    const line = $(`[data-annotation-line="${slot}"]`);
    const projection = projections[slot];
    const visible = Boolean(annotation && card && line && projection?.visible);
    if (line) line.classList.toggle('annotation-line-hidden', !visible);
    if (!visible) return;

    const cardRect = card.getBoundingClientRect();
    const cardIsLeft = ['beta', 'loop'].includes(slot);
    const startX = (cardIsLeft ? cardRect.right : cardRect.left) - viewerRect.left;
    const startY = cardRect.top - viewerRect.top + cardRect.height / 2;
    const bendX = startX + (projection.x - startX) * 0.58;
    $('path', line).setAttribute('d', `M${startX.toFixed(1)} ${startY.toFixed(1)}H${bendX.toFixed(1)}L${projection.x.toFixed(1)} ${projection.y.toFixed(1)}`);
    $('circle', line).setAttribute('cx', projection.x.toFixed(1));
    $('circle', line).setAttribute('cy', projection.y.toFixed(1));
  });
}

function updateResidueTooltip(hit) {
  const tooltip = $('#residueTooltip');
  if (!tooltip) return;
  if (!hit?.residue) {
    tooltip.classList.remove('visible');
    return;
  }
  const viewerRect = $('#viewerStage').getBoundingClientRect();
  const left = Math.min(viewerRect.width - 168, Math.max(8, hit.clientX - viewerRect.left + 14));
  const top = Math.min(viewerRect.height - 74, Math.max(60, hit.clientY - viewerRect.top + 14));
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
  $('strong', tooltip).textContent = `${residueCode(hit.residue)} · Chain ${hit.residue.chainId}`;
  $('span', tooltip).textContent = `${Math.round(getState().stage)}% folded (illustrative / 示意)`;
  tooltip.classList.add('visible');
}

function handleRendererHover(hit) {
  updateResidueTooltip(hit);
  const residueKey = hit?.residueKey ?? null;
  if (getState().hoveredResidueKey !== residueKey) setState({ hoveredResidueKey: residueKey });
}

function handleRendererSelect(hit) {
  const residueKey = hit?.residueKey ?? null;
  if (getState().selectedResidueKey !== residueKey) setState({ selectedResidueKey: residueKey });
}

function sparkline(colour, shape) {
  return `<svg viewBox="0 0 130 30" preserveAspectRatio="none" aria-hidden="true"><path d="${shape}" fill="none" stroke="${colour}" stroke-width="1.5"/><path d="${shape}V30H0Z" fill="${colour}" opacity=".08"/></svg>`;
}

function renderMetrics(protein, progress) {
  const fraction = progress / 100;
  const rmsd = ((1 - fraction) * 16.4).toFixed(2);
  const radius = (protein.radius * (1 + (1 - fraction) * 0.52)).toFixed(1);
  const surface = Math.round(protein.surface * (1 + (1 - fraction) * 0.35)).toLocaleString('en-US');
  const bonds = Math.round(protein.hBonds * (0.15 + fraction * 0.85));
  const metrics = [
    ['RMSD', rmsd, 'Å', '#3e7cf1', 'M0 4C30 5 54 11 77 17s35 9 53 9'],
    ['Radius', radius, 'Å', '#34bea7', 'M0 3C28 5 55 11 79 17s33 8 51 9'],
    ['Surface', surface, 'Å²', '#8b65df', 'M0 5C25 8 45 14 65 19s42 8 65 5'],
    ['H-bonds', bonds, '', '#f39a36', 'M0 26C28 25 50 22 73 18s36-9 57-15'],
  ];
  $('#metricsGrid').innerHTML = metrics.map(([name, value, unit, colour, shape]) => `
    <article class="metric-card card">
      <span>${name}<button type="button" aria-label="About ${name}">?</button></span>
      <strong>${value}<small>${unit}</small></strong>
      ${sparkline(colour, shape)}
    </article>
  `).join('');
}

function renderForces(protein, progress) {
  const fraction = progress / 100;
  const entries = [
    ['H-bonds', Math.round(protein.hBonds * fraction), protein.hBonds, '#3e7cf1'],
    ['Contacts', Math.round(protein.contacts * fraction), protein.contacts, '#34bea7'],
    ['Salt bridges', Math.round(protein.salts * fraction), protein.salts, '#8b65df'],
    ['Disulfides', protein.disulfides, protein.disulfides || '', '#f39a36'],
  ];
  $('#forceGrid').innerHTML = entries.map(([label, value, total, colour]) => `
    <div class="force-item"><span><i style="--force:${colour}"></i>${label}</span><strong>${value}${total !== '' ? `<small> / ${total}</small>` : ''}</strong></div>
  `).join('');
}

function renderTimeline(state) {
  const stage = stageForProgress(state.stage);
  $('#timelineSlider').value = state.stage;
  $('#timelineStage').textContent = stage.name;
  $('#timelineDescription').textContent = stage.description;
  $('#timelinePercent').textContent = `${Math.round(state.stage)}%`;
  $('#stageChip').textContent = `Stage ${stage.id} / 5`;
  $('#stageHeadline').textContent = stage.subtitle;
  $('#playButton').classList.toggle('playing', state.playing);
  $('#playButton span').textContent = state.playing ? 'Ⅱ' : '▶';
}

function renderTemperature(state, protein) {
  const folded = state.temperature < protein.melt;
  $('#temperatureValue').textContent = state.temperature;
  $('#temperatureSlider').value = state.temperature;
  $('#meltingValue').textContent = protein.melt;
  $('#temperatureState').textContent = folded ? 'Folded' : 'Unfolded';
  $('#temperatureState').classList.toggle('hot', !folded);
}

function updateStaticControls(state) {
  document.documentElement.dataset.theme = state.theme;
  $$('.mode-button').forEach((button) => button.classList.toggle('active', button.dataset.mode === state.mode));
  $$('.subnav-button').forEach((button) => button.classList.toggle('active', button.dataset.leftTab === state.leftTab));
  $$('.detail-tab').forEach((button) => button.classList.toggle('active', button.dataset.rightTab === state.rightTab));
  $$('.representation-button').forEach((button) => button.classList.toggle('active', button.dataset.representation === state.representation));
  $$('.camera-presets button').forEach((button) => button.classList.toggle('active', button.dataset.camera === state.cameraPreset));
  $('#colourMode').value = state.colourMode;
  $('#annotationButton').classList.toggle('active', state.showAnnotations);
  $('#viewerStage').classList.toggle('hide-annotations', !state.showAnnotations);
  $('#viewerStage').classList.toggle('hide-structure', Boolean(state.structureHidden));
  $('#viewerStage').dataset.camera = state.cameraPreset;
  $('#viewerStage').dataset.representation = state.representation;
  $('#viewerStage').dataset.colour = state.colourMode;
  document.body.classList.toggle('about-protein-mode', state.rightTab === 'about');
}

function render(state) {
  const protein = proteinById(state.proteinId);
  const progress = Math.max(0, Math.min(100, state.stage));
  let structure = null;
  let structureFailure = null;
  try {
    structure = getLocalStructure(state.proteinId);
  } catch (error) {
    structureFailure = error;
    console.error(`Foldscape could not parse ${state.proteinId}.`, error);
  }
  activeStructure = structure;
  renderProteinList($('#proteinSearch').value);
  renderLeftPanel(state, structure);
  renderSequence(structure, state);
  renderAnnotations(structure);
  renderForces(protein, progress);
  renderMetrics(protein, progress);
  renderTimeline(state);
  renderTemperature(state, protein);
  updateStaticControls(state);

  const energy = (protein.energy * progress / 100).toFixed(1);
  $('#energyValue').textContent = energy;
  $('#energyPill').textContent = `ΔG ≈ ${energy} kcal/mol`;
  $('#nativeContactsText').innerHTML = `${Math.round(progress)}% of native contacts<br/>formed`;
  syncProteinRenderer(state, structure, structureFailure);
}

function handleStateUpdate(state) {
  const changedKeys = lastRenderedState
    ? Object.keys(state).filter((key) => state[key] !== lastRenderedState[key])
    : [];
  const residueOnly = changedKeys.length > 0
    && changedKeys.every((key) => ['hoveredResidueKey', 'selectedResidueKey'].includes(key));

  if (residueOnly && activeStructure) {
    renderSequence(activeStructure, state);
    const selectionKey = state.hoveredResidueKey || state.selectedResidueKey || null;
    if (rendererState.selectionKey !== selectionKey) {
      proteinRenderer?.setSelection(selectionKey);
      rendererState.selectionKey = selectionKey;
    }
  } else {
    render(state);
  }
  lastRenderedState = state;
}

function stopPlayback() {
  if (playbackTimer) window.clearInterval(playbackTimer);
  playbackTimer = null;
  if (getState().playing) setState({ playing: false });
}

function startPlayback() {
  if (playbackTimer) return;
  if (getState().stage >= 100) setState({ stage: 0 });
  setState({ playing: true });
  playbackTimer = window.setInterval(() => {
    const state = getState();
    const next = Math.min(100, state.stage + state.speed * 1.25);
    if (next >= 100) {
      window.clearInterval(playbackTimer);
      playbackTimer = null;
      setState({ stage: 100, playing: false });
      return;
    }
    setState({ stage: next });
  }, 80);
}

function bindEvents() {
  $('#proteinSearch').addEventListener('input', (event) => renderProteinList(event.target.value));
  $$('.mode-button').forEach((button) => button.addEventListener('click', () => setState({ mode: button.dataset.mode })));
  $$('.subnav-button').forEach((button) => button.addEventListener('click', () => setState({ leftTab: button.dataset.leftTab })));
  $$('.detail-tab').forEach((button) => button.addEventListener('click', () => setState({ rightTab: button.dataset.rightTab })));
  $$('.representation-button').forEach((button) => button.addEventListener('click', () => setState({ representation: button.dataset.representation })));
  $$('.camera-presets button').forEach((button) => button.addEventListener('click', () => {
    proteinRenderer?.setCameraPreset(button.dataset.camera, true);
    rendererState.cameraPreset = button.dataset.camera;
    setState({ cameraPreset: button.dataset.camera });
  }));
  $('#themeButton').addEventListener('click', () => setState({ theme: getState().theme === 'light' ? 'dark' : 'light' }));
  $('#colourMode').addEventListener('change', (event) => setState({ colourMode: event.target.value }));
  $('#annotationButton').addEventListener('click', () => setState({ showAnnotations: !getState().showAnnotations }));
  $('#visibilityButton').addEventListener('click', () => setState({ structureHidden: !getState().structureHidden }));
  $('#temperatureSlider').addEventListener('input', (event) => setState({ temperature: Number(event.target.value) }));
  $('#timelineSlider').addEventListener('input', (event) => { stopPlayback(); setState({ stage: Number(event.target.value) }); });
  $('#jumpStart').addEventListener('click', () => { stopPlayback(); setState({ stage: 0 }); });
  $('#jumpEnd').addEventListener('click', () => { stopPlayback(); setState({ stage: 100 }); });
  $('#stepBack').addEventListener('click', () => { stopPlayback(); setState({ stage: Math.max(0, getState().stage - 10) }); });
  $('#stepForward').addEventListener('click', () => { stopPlayback(); setState({ stage: Math.min(100, getState().stage + 10) }); });
  $('#playButton').addEventListener('click', () => getState().playing ? stopPlayback() : startPlayback());
  $('#speedSelect').addEventListener('change', (event) => setState({ speed: Number(event.target.value) }));
  $('#resetView').addEventListener('click', () => {
    proteinRenderer?.setCameraPreset('front', true);
    rendererState.cameraPreset = 'front';
    setState({ cameraPreset: 'front' });
  });
  $('#saveScreenshot').addEventListener('click', () => {
    if (proteinRenderer && hasLocalStructure(getState().proteinId)) {
      proteinRenderer.downloadScreenshot(`foldscape-${getState().proteinId.toLowerCase()}.png`);
    }
  });

  const dialog = $('#aboutDialog');
  $('#helpButton').addEventListener('click', () => dialog.showModal());
  $('#closeAbout').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
}

subscribe(handleStateUpdate);
initialiseProteinRenderer();
bindEvents();
const initialRenderState = getState();
render(initialRenderState);
lastRenderedState = initialRenderState;
