import { proteinById, proteins, stageDescriptionFor, stageForProgress, stages } from './data/proteins.js';
import { customProteinProfile } from './dna/custom-protein.js';
import { chainSequences, matchBuiltInProtein } from './dna/match-builtin.js';
import { translateDna } from './dna/translate.js';
import { getState, setState, subscribe } from './state.js';
import { estimateResidueFoldedness, foldednessForDisplayResidue } from './folding/residue-foldedness.js';
import { foldPathwayFor } from './folding/fold-pathway.js';
import { createAnnotationAnchors } from './structure/annotations.js';
import { structureElements } from './structure/elements.js';
import {
  parsePredictedStructure, predictionBlocker, requestPrediction, sequenceOnlyStructure,
} from './structure/esmfold.js';
import { hasLocalStructure, getLocalStructure, localStructureIds } from './structure/local-structures.js';
import { ProteinRenderer } from './structure/ProteinRenderer.js';
import { aminoAcidInfo, residueByKey, residueCode, secondaryLabel } from './structure/residue-data.js';
import { createSequenceView, displayKeyForResidue, isSequenceGap } from './structure/sequence.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let playbackFrame = null;
let lastPlaybackTime = null;
// Percent of the folding timeline per second at 1× speed (8 s end to end).
const PLAYBACK_RATE = 12.5;
const METRIC_INTERVAL_MS = 90;
let lastMetricsAt = 0;
let activeProtein = null;
let activeCoordinateStructure = null;
let metricsProteinId = null;
let proteinRenderer = null;
let sequenceStructure = null;
let sequenceView = null;
let annotationStructure = null;
let annotationAnchors = {};
let activeStructure = null;
let lastRenderedState = null;
// Proteins translated from the user's DNA, newest last. Each entry:
// { id, protein, sequenceStructure, structure, failure }.
const customEntries = new Map();
const MAX_CUSTOM_ENTRIES = 5;
let customCounter = 0;
let predictionController = null;
let builtInCandidates = null;

const EXAMPLE_GENES = {
  ubiquitin: 'ATGCAGATTTTTGTGAAAACCCTGACCGGCAAAACCATTACCCTGGAAGTGGAACCGAGCGATACCATTGAAAACGTGAAAGCGAAAATTCAGGATAAAGAAGGCATTCCGCCGGATCAGCAGCGTCTGATTTTTGCGGGCAAACAGCTGGAAGATGGCCGTACCCTGAGCGATTATAACATTCAGAAAGAAAGCACCCTGCATCTGGTGCTGCGTCTGCGTGGCGGCTAA',
  trpcage: 'ATGAACCTGTATATTCAGTGGCTGAAAGATGGCGGCCCGAGCAGCGGCCGTCCGCCGCCGAGCTAA',
};

const rendererState = {
  proteinId: null,
  structure: undefined,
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

function updateStructureError(message = '', title = '3D structure unavailable') {
  const error = $('#structureError');
  if (!error) return;
  $('strong', error).textContent = title;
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
  proteinRenderer.setFoldProgress(Math.max(0, Math.min(100, state.stage)) / 100);

  if (!structure) {
    if (rendererState.structure !== null) proteinRenderer.setStructure(null);
    rendererState.proteinId = state.proteinId;
    rendererState.structure = null;
    viewer.classList.remove('webgl-ready');
    viewer.classList.add('webgl-fallback');
    updateStructureError(
      structureFailure?.message || `${state.proteinId} has no valid local PDB structure.`,
      structureFailure?.title,
    );
    updateRendererStatus({
      type: structureFailure?.statusType || 'fallback',
      message: structureFailure?.status || `${state.proteinId} structure error`,
    });
    return;
  }

  viewer.classList.remove('webgl-fallback');
  // Keyed on the structure object, so a prediction that arrives for the
  // protein already on screen is still sent to the renderer.
  if (rendererState.structure !== structure) {
    updateRendererStatus({ type: 'loading', message: `Building ${state.proteinId} in 3D…` });
    proteinRenderer.setStructure(structure);
    rendererState.proteinId = state.proteinId;
    rendererState.structure = structure;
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
  const catalogue = [...customEntries.values()].reverse().map(({ protein }) => protein).concat(proteins);
  const visible = catalogue.filter((protein) => `${protein.name} ${protein.id} ${protein.tag} ${protein.topic}`.toLowerCase().includes(term));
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

function renderSequenceFoldedness(structure, state) {
  const foldedness = estimateResidueFoldedness(structure, state.stage);
  $$('[data-residue-key]', $('#sequenceStrip')).forEach((button) => {
    const residueFoldedness = foldednessForDisplayResidue(sequenceView, foldedness, button.dataset.residueKey);
    const percent = Math.round(residueFoldedness * 1000) / 10;
    if (button.dataset.folded === String(percent)) return;
    button.style.setProperty('--folded-percent', `${percent}%`);
    button.dataset.folded = String(percent);
  });
}

function renderSequence(structure, state) {
  buildSequence(structure);
  const effectiveKey = state.hoveredResidueKey || state.selectedResidueKey;
  const displayKey = displayKeyForResidue(sequenceView, effectiveKey);

  $$('[data-residue-key]', $('#sequenceStrip')).forEach((button) => {
    button.classList.toggle('hovered', Boolean(state.hoveredResidueKey) && button.dataset.residueKey === displayKey);
    button.classList.toggle('selected', !state.hoveredResidueKey && Boolean(state.selectedResidueKey) && button.dataset.residueKey === displayKey);
  });
  renderSequenceFoldedness(structure, state);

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
  const confidence = structure?.sequenceOnly
    ? 'no 3D model'
    : `${structure?.bFactorLabel ?? 'B-factor'} ${bFactor.toFixed(1)}`;
  $('small', preview).textContent = `${info.chemistry} · ${secondaryLabel(residue.secondary)} · ${confidence}`;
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

/**
 * Folding numbers measured on the animated model itself (Cα RMSD to the PDB
 * structure, radius of gyration, fraction of native contacts Q, and how much
 * secondary structure has formed). Proteins without coordinates fall back to
 * a simple linear estimate.
 */
function foldingMetrics(protein, structure, progress) {
  const pathway = structure?.residues?.some((residue) => residue.ca) ? foldPathwayFor(structure) : null;
  if (!pathway?.count) {
    const fraction = progress / 100;
    return {
      rmsd: (1 - fraction) * 16.4,
      radius: protein.radius * (1 + (1 - fraction) * 0.52),
      surface: protein.surface * (1 + (1 - fraction) * 0.35),
      contacts: fraction,
      secondary: fraction,
    };
  }
  const metrics = pathway.metricsAt(progress / 100);
  const expansion = metrics.radiusOfGyration / Math.max(1e-6, metrics.nativeRadiusOfGyration);
  return {
    rmsd: metrics.rmsd,
    radius: protein.radius * expansion,
    surface: protein.surface * Math.min(2.5, expansion ** 2),
    contacts: metrics.nativeContacts,
    secondary: metrics.secondaryFormed,
  };
}

function renderMetrics(protein, metrics) {
  const hydrogenBonds = 0.65 * metrics.secondary + 0.35 * metrics.contacts;
  const values = {
    RMSD: metrics.rmsd.toFixed(2),
    Radius: metrics.radius.toFixed(1),
    Surface: Math.round(metrics.surface).toLocaleString('en-US'),
    'H-bonds': Math.round(protein.hBonds * (0.08 + 0.92 * hydrogenBonds)),
  };
  if (metricsProteinId !== protein.id || !$('#metricsGrid [data-metric]')) {
    metricsProteinId = protein.id;
    const cards = [
      ['RMSD', 'Å', '#3e7cf1', 'M0 4C30 5 54 11 77 17s35 9 53 9'],
      ['Radius', 'Å', '#34bea7', 'M0 3C28 5 55 11 79 17s33 8 51 9'],
      ['Surface', 'Å²', '#8b65df', 'M0 5C25 8 45 14 65 19s42 8 65 5'],
      ['H-bonds', '', '#f39a36', 'M0 26C28 25 50 22 73 18s36-9 57-15'],
    ];
    $('#metricsGrid').innerHTML = cards.map(([name, unit, colour, shape]) => `
      <article class="metric-card card">
        <span>${name}<button type="button" aria-label="About ${name}">?</button></span>
        <strong><b data-metric="${name}"></b><small>${unit}</small></strong>
        ${sparkline(colour, shape)}
      </article>
    `).join('');
  }
  $$('#metricsGrid [data-metric]').forEach((element) => {
    const value = String(values[element.dataset.metric]);
    if (element.textContent !== value) element.textContent = value;
  });
}

function renderForces(protein, metrics) {
  const hydrogenBonds = 0.65 * metrics.secondary + 0.35 * metrics.contacts;
  const entries = [
    ['H-bonds', Math.round(protein.hBonds * hydrogenBonds), protein.hBonds, '#3e7cf1'],
    ['Contacts', Math.round(protein.contacts * metrics.contacts), protein.contacts, '#34bea7'],
    ['Salt bridges', Math.round(protein.salts * metrics.contacts), protein.salts, '#8b65df'],
    ['Disulfides', protein.disulfides, protein.disulfides || '', '#f39a36'],
  ];
  const markup = entries.map(([label, value, total, colour]) => `
    <div class="force-item"><span><i style="--force:${colour}"></i>${label}</span><strong>${value}${total !== '' ? `<small> / ${total}</small>` : ''}</strong></div>
  `).join('');
  const grid = $('#forceGrid');
  if (grid.dataset.markup !== markup) {
    grid.innerHTML = markup;
    grid.dataset.markup = markup;
  }
}

function renderFoldingNumbers(protein, structure, progress) {
  const metrics = foldingMetrics(protein, structure, progress);
  renderForces(protein, metrics);
  renderMetrics(protein, metrics);
  const energy = (protein.energy * (0.3 * metrics.secondary + 0.7 * metrics.contacts)).toFixed(1);
  $('#energyValue').textContent = energy;
  $('#energyPill').textContent = `ΔG ≈ ${energy} kcal/mol`;
  $('#nativeContactsText').innerHTML = `${Math.round(metrics.contacts * 100)}% of native contacts<br/>formed`;
}

function renderTimeline(state) {
  const stage = stageForProgress(state.stage);
  $('#timelineSlider').value = state.stage;
  $('#timelineStage').textContent = stage.name;
  $('#timelineDescription').textContent = stageDescriptionFor(stage, activeProtein);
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
  const custom = customEntries.get(state.proteinId);
  const protein = custom?.protein ?? proteinById(state.proteinId);
  const progress = Math.max(0, Math.min(100, state.stage));
  let structure = null;
  let structureFailure = null;
  if (custom) {
    structure = custom.structure;
    structureFailure = structure ? null : custom.failure;
  } else {
    try {
      structure = getLocalStructure(state.proteinId);
    } catch (error) {
      structureFailure = error;
      console.error(`Foldscape could not parse ${state.proteinId}.`, error);
    }
  }
  // Without coordinates the sequence strip still shows the translated protein.
  const viewStructure = structure ?? custom?.sequenceStructure ?? null;
  activeStructure = viewStructure;
  renderProteinList($('#proteinSearch').value);
  renderLeftPanel(state, viewStructure);
  renderSequence(viewStructure, state);
  renderAnnotations(structure);
  activeProtein = protein;
  activeCoordinateStructure = structure;
  renderFoldingNumbers(protein, structure, progress);
  lastMetricsAt = performance.now();
  renderTimeline(state);
  renderTemperature(state, protein);
  updateStaticControls(state);
  syncProteinRenderer(state, structure, structureFailure);
}

// Only the folding progress changed (timeline drag or playback): update the
// pieces that depend on it and leave lists, panels and the 3D scene setup alone.
function renderProgress(state) {
  const progress = Math.max(0, Math.min(100, state.stage));
  proteinRenderer?.setFoldProgress(progress / 100);
  renderTimeline(state);
  if (activeStructure) renderSequenceFoldedness(activeStructure, state);
  const activeStage = stageForProgress(progress);
  $$('[data-stage]').forEach((button) => button.classList.toggle('active', Number(button.dataset.stage) === activeStage.id));
  const now = performance.now();
  const settled = !state.playing || progress >= 100 || progress <= 0;
  if (activeProtein && (settled || now - lastMetricsAt >= METRIC_INTERVAL_MS)) {
    lastMetricsAt = now;
    renderFoldingNumbers(activeProtein, activeCoordinateStructure, progress);
  }
}

function handleStateUpdate(state) {
  const changedKeys = lastRenderedState
    ? Object.keys(state).filter((key) => state[key] !== lastRenderedState[key])
    : [];
  const residueOnly = changedKeys.length > 0
    && changedKeys.every((key) => ['hoveredResidueKey', 'selectedResidueKey'].includes(key));
  const progressOnly = changedKeys.length > 0
    && changedKeys.every((key) => ['stage', 'playing', 'speed'].includes(key));

  if (progressOnly && activeProtein) {
    renderProgress(state);
  } else if (residueOnly && activeStructure) {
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
  if (playbackFrame) cancelAnimationFrame(playbackFrame);
  playbackFrame = null;
  lastPlaybackTime = null;
  if (getState().playing) setState({ playing: false });
}

// Playback advances by real elapsed time on every display frame, so it stays
// smooth on fast screens and keeps its pace when a frame is slow.
function playbackTick(now) {
  if (lastPlaybackTime === null) lastPlaybackTime = now;
  const elapsed = Math.min(0.1, Math.max(0, (now - lastPlaybackTime) / 1000));
  lastPlaybackTime = now;
  const state = getState();
  const next = Math.min(100, state.stage + elapsed * PLAYBACK_RATE * state.speed);
  if (next >= 100) {
    playbackFrame = null;
    lastPlaybackTime = null;
    setState({ stage: 100, playing: false });
    return;
  }
  setState({ stage: next });
  playbackFrame = requestAnimationFrame(playbackTick);
}

function startPlayback() {
  if (playbackFrame) return;
  if (getState().stage >= 100) setState({ stage: 0 });
  setState({ playing: true });
  lastPlaybackTime = null;
  playbackFrame = requestAnimationFrame(playbackTick);
}

function builtInProteinCandidates() {
  if (builtInCandidates) return builtInCandidates;
  builtInCandidates = localStructureIds().flatMap((id) => {
    try {
      return [{ id, name: proteinById(id).name, sequences: chainSequences(getLocalStructure(id)) }];
    } catch {
      return [];
    }
  });
  return builtInCandidates;
}

function setDnaStatus(message, tone = '') {
  const status = $('#dnaStatus');
  status.textContent = message;
  status.className = `dna-status ${tone}`;
}

function showTranslation(result) {
  $('#dnaResult').hidden = false;
  $('#dnaMrna').textContent = result.mrna.length > 90 ? `${result.mrna.slice(0, 90)}… (${result.mrna.length} nt)` : result.mrna;
  $('#dnaProtein').textContent = result.protein;
  const start = result.startFound ? `Starts at AUG, base ${result.startIndex + 1}` : 'No AUG found, read from base 1';
  const stop = result.stopCodon ? `stops at ${result.stopCodon}` : 'no stop codon before the end';
  $('#dnaFrame').textContent = `${start}; ${stop}; ${result.protein.length} amino acids.`;
}

function addCustomEntry(entry) {
  customEntries.set(entry.id, entry);
  const current = getState().proteinId;
  for (const id of customEntries.keys()) {
    if (customEntries.size <= MAX_CUSTOM_ENTRIES) break;
    if (id !== current) customEntries.delete(id);
  }
}

async function handleDnaSubmit(event) {
  event.preventDefault();
  let result;
  try {
    result = translateDna($('#dnaInput').value);
  } catch (error) {
    $('#dnaResult').hidden = true;
    setDnaStatus(error.message, 'error');
    return;
  }
  showTranslation(result);
  predictionController?.abort();
  predictionController = null;

  const match = matchBuiltInProtein(result.protein, builtInProteinCandidates());
  if (match) {
    setDnaStatus(`This is ${match.name} (${match.id}). Showing its experimental PDB structure.`, 'success');
    setState({ proteinId: match.id, hoveredResidueKey: null, selectedResidueKey: null });
    return;
  }

  customCounter += 1;
  const id = `DNA-${customCounter}`;
  const blocker = predictionBlocker(result.protein);
  const entry = {
    id,
    protein: customProteinProfile(result.protein, { id }),
    sequenceStructure: sequenceOnlyStructure(result.protein, id),
    structure: null,
    failure: blocker
      ? { title: 'Sequence only', message: blocker, status: 'Sequence only' }
      : {
        title: 'Predicting structure…',
        message: 'ESMFold is folding your protein online. Long sequences can take up to about half a minute.',
        status: 'Predicting with ESMFold…',
        statusType: 'loading',
      },
  };
  addCustomEntry(entry);
  setState({ proteinId: id, hoveredResidueKey: null, selectedResidueKey: null });

  if (blocker) {
    setDnaStatus(`Not a built-in protein. ${blocker} Showing the sequence only.`, 'error');
    return;
  }
  setDnaStatus('Not a built-in protein. Predicting its structure with ESMFold…', 'loading');

  const controller = new AbortController();
  predictionController = controller;
  try {
    const pdbText = await requestPrediction(result.protein, { signal: controller.signal });
    entry.structure = parsePredictedStructure(pdbText, { id, sequence: result.protein });
    entry.protein = customProteinProfile(result.protein, { id, predicted: true });
    entry.failure = null;
    setDnaStatus('Predicted by ESMFold. Colour by B-factor to see its confidence (pLDDT); secondary structure is estimated from the model.', 'success');
  } catch (error) {
    if (error.code === 'cancelled') return;
    entry.failure = {
      title: 'Prediction unavailable',
      message: `${error.message} Showing the sequence only.`,
      status: 'Sequence only',
    };
    setDnaStatus(`${error.message} Showing the sequence only.`, 'error');
  } finally {
    if (predictionController === controller) predictionController = null;
  }
  if (getState().proteinId === id) setState({});
  else renderProteinList($('#proteinSearch').value);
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
    const { proteinId } = getState();
    if (proteinRenderer && (hasLocalStructure(proteinId) || customEntries.get(proteinId)?.structure)) {
      proteinRenderer.downloadScreenshot(`foldscape-${proteinId.toLowerCase()}.png`);
    }
  });

  const dnaDialog = $('#dnaDialog');
  $('#dnaButton').addEventListener('click', () => dnaDialog.showModal());
  $('#closeDna').addEventListener('click', () => dnaDialog.close());
  dnaDialog.addEventListener('click', (event) => { if (event.target === dnaDialog) dnaDialog.close(); });
  $('#dnaForm').addEventListener('submit', handleDnaSubmit);
  $$('[data-dna-example]').forEach((button) => button.addEventListener('click', () => {
    $('#dnaInput').value = EXAMPLE_GENES[button.dataset.dnaExample];
    $('#dnaInput').focus();
  }));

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
