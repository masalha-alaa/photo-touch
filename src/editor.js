import { effects, original } from './effects.js';
import { renderer } from './render.js';
import { getAiAvailability, renderAnime, renderCloudflare } from './ai-render.js';
import { dragFaceRegion, initialFaceRegion, moveFaceRegion, restoreFace } from './face-region.js';

const byId = (id) => document.getElementById(id);
const stage = byId('stage');
const preview = byId('preview');
const sourceCanvas = byId('source-canvas');
const resultCanvas = byId('result-canvas');
const effectCanvas = document.createElement('canvas');
const split = byId('split-range');
const strength = byId('strength');
const strengthValue = byId('strength-value');
const filters = byId('filters');
const categories = byId('categories');
const aiToggle = byId('ai-toggle');
const aiPanel = byId('ai-panel');
const aiEngine = byId('ai-engine');
const aiStyle = byId('ai-style');
const aiPrompt = byId('ai-prompt');
const aiGenerate = byId('ai-generate');
const aiCancel = byId('ai-cancel');
const protectFaceButton = byId('ai-protect-face');
const alignFaceButton = byId('ai-align-face');
const clearFaceButton = byId('ai-clear-face');
const faceSelection = byId('face-selection');
const faceOutline = byId('face-outline');
const compareButton = byId('compare-button');
const exportButton = byId('export-button');
const exportOptions = byId('export-options');
const sampleButton = byId('sample-button');
const fileInput = byId('file-input');
const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
const resultContext = resultCanvas.getContext('2d');
const effectContext = effectCanvas.getContext('2d');
const sample = new URL('../assets/dolomites.webp', import.meta.url);
const photoEffects = [...effects, original];
const cardsByEffect = new Map();
const thumbsInView = new Set();

let photo;
let previewPixels;
let thumbnailPixels;
let selected = effects[0];
let readyEffect = null;
let category = 'All';
let loadVersion = 0;
let renderVersion = 0;
let photoVersion = 0;
let previewQueued = false;
let drawFrame = 0;
let creatingThumb = false;
let exporting = false;
let aiAvailability;
let aiJob;
let aiMessage = '';
let faceRegion;
let facePlacement;

function showNotice(message = '') {
  const notice = byId('notice');
  notice.textContent = message;
  notice.hidden = !message;
}

function setStageSize() {
  if (!photo) return;
  const style = getComputedStyle(stage);
  const maxWidth = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const maxHeight = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const scale = Math.min(maxWidth / photo.width, maxHeight / photo.height, 1);
  preview.style.setProperty('--preview-width', Math.max(1, Math.floor(photo.width * scale)) + 'px');
  preview.style.setProperty('--preview-height', Math.max(1, Math.floor(photo.height * scale)) + 'px');
}

function fit(width, height, maxEdge, maxPixels = Infinity) {
  const scale = Math.min(1, maxEdge / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

function photoData(image, width, height, crop = false) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  if (crop) {
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
  } else {
    context.drawImage(image, 0, 0, width, height);
  }
  return context.getImageData(0, 0, width, height);
}

function compositeArtwork(context, originalImage, editedImage, amount) {
  const { width, height } = context.canvas;
  context.clearRect(0, 0, width, height);
  if (amount < 1) {
    context.globalAlpha = 1 - amount;
    context.drawImage(originalImage, 0, 0, width, height);
  }
  if (amount > 0) {
    // Adding premultiplied pixels preserves source alpha at intermediate strengths.
    context.globalCompositeOperation = 'lighter';
    context.globalAlpha = amount;
    context.drawImage(editedImage, 0, 0, width, height);
  }
  context.globalAlpha = 1;
  context.globalCompositeOperation = 'source-over';
}

function drawPreview() {
  if (facePlacement?.kind === 'target') {
    compositeArtwork(resultContext, sourceCanvas, selected.generated, 1);
    return;
  }
  const amount = readyEffect === selected ? Number(strength.value) / 100 : 0;
  compositeArtwork(resultContext, sourceCanvas, selected.artwork ?? effectCanvas, amount);
}

function scheduleDraw() {
  if (!drawFrame) {
    drawFrame = requestAnimationFrame(() => {
      drawFrame = 0;
      drawPreview();
    });
  }
}

async function updatePreview() {
  if (!previewPixels) return;
  const version = ++renderVersion;
  const effect = selected;
  readyEffect = null;
  drawPreview();
  if (effect === original) return;
  if (effect.artwork) {
    readyEffect = effect;
    drawPreview();
    return;
  }
  try {
    const pixels = await renderer.render(previewPixels, { effect, strength: 1 });
    if (version !== renderVersion) return;
    effectContext.putImageData(pixels, 0, 0);
    readyEffect = effect;
    drawPreview();
  } catch {
    if (version === renderVersion) showNotice('Could not apply this filter. Try another filter or reopen the photo.');
  }
}

function schedulePreview() {
  // Coalesce rapid filter changes and let the browser paint pressed states before rendering.
  ++renderVersion;
  if (previewQueued) return;
  previewQueued = true;
  requestAnimationFrame(() => {
    previewQueued = false;
    void updatePreview();
  });
}

function refreshStrength() {
  const percent = strength.value + '%';
  strength.style.setProperty('--fill', percent);
  strengthValue.value = percent;
  strength.setAttribute('aria-valuetext', percent);
}

function selectEffect(effect) {
  cancelAi();
  finishFacePlacement(false, false);
  selected = effect;
  byId('selected-name').textContent = effect.name;
  byId('reset-button').disabled = effect === original;
  strength.disabled = effect === original;
  strength.value = 100;
  refreshStrength();
  for (const [item, card] of cardsByEffect) {
    card.setAttribute('aria-pressed', item === selected);
  }
  showNotice();
  schedulePreview();
  refreshAi();
}

function updateFaceOutline(region) {
  Object.assign(faceOutline.style, {
    left: region.x * 100 + '%',
    top: region.y * 100 + '%',
    width: region.width * 100 + '%',
    height: region.height * 100 + '%',
  });
}

function beginFacePlacement(kind, button) {
  if (!photo || aiJob || facePlacement) return;
  const region = (kind === 'target' ? selected.faceTarget ?? faceRegion : faceRegion)
    ?? initialFaceRegion(photo.width / photo.height);
  facePlacement = { kind, region, button };
  preview.dataset.faceMode = kind;
  byId('workspace-title').textContent = kind === 'target' ? 'Align the face' : 'Mark the face';
  byId('face-actions').hidden = false;
  byId('face-help').hidden = false;
  compareButton.hidden = true;
  exportButton.disabled = true;
  setExportMenu(false);
  faceSelection.hidden = false;
  updateFaceOutline(region);
  drawPreview();
  refreshAi();
  faceSelection.focus({ preventScroll: true });
  byId('workspace-title').scrollIntoView({ block: 'nearest' });
}

function applyFaceRegion() {
  if (!selected.generated) return;
  selected.artwork = restoreFace(photo.image, selected.generated, faceRegion, selected.faceTarget);
}

function finishFacePlacement(apply, returnFocus = true) {
  if (!facePlacement) return;
  const { kind, region, button } = facePlacement;
  facePlacement = undefined;
  delete preview.dataset.faceMode;
  byId('workspace-title').textContent = 'Workspace';
  byId('face-actions').hidden = true;
  byId('face-help').hidden = true;
  compareButton.hidden = false;
  exportButton.disabled = exporting;
  faceSelection.hidden = true;
  if (apply) {
    if (kind === 'source') faceRegion = region;
    else selected.faceTarget = region;
    applyFaceRegion();
  }
  drawPreview();
  refreshAi();
  if (returnFocus) button.focus();
}

function facePoint(event) {
  const rect = faceSelection.getBoundingClientRect();
  const percent = (position, offset, size) => Math.min(1, Math.max(0, (position - offset) / size));
  return { x: percent(event.clientX, rect.left, rect.width), y: percent(event.clientY, rect.top, rect.height) };
}

function refreshAi() {
  const cloud = aiEngine.value === 'cloudflare';
  const custom = cloud && aiStyle.value === 'custom';
  const ready = Boolean(aiAvailability?.[aiEngine.value]);
  byId('ai-style-field').hidden = !cloud;
  byId('ai-prompt-field').hidden = !custom;
  byId('ai-privacy').textContent = cloud
    ? (faceRegion ? 'Sends the photo and a face crop to Cloudflare.' : 'Sends a resized copy to Cloudflare.')
    : 'Runs on this device.';
  byId('ai-face-tools').hidden = !cloud;
  protectFaceButton.disabled = !photo || Boolean(aiJob || facePlacement);
  protectFaceButton.setAttribute('aria-pressed', String(Boolean(faceRegion)));
  protectFaceButton.textContent = faceRegion ? 'Adjust selection' : 'Protect face';
  alignFaceButton.hidden = !faceRegion || !selected.generated;
  alignFaceButton.disabled = Boolean(aiJob || facePlacement);
  clearFaceButton.hidden = !faceRegion;
  clearFaceButton.disabled = Boolean(aiJob || facePlacement);

  aiEngine.disabled = Boolean(aiJob);
  aiStyle.disabled = Boolean(aiJob);
  aiPrompt.disabled = Boolean(aiJob);
  aiGenerate.disabled = !photo || !ready || Boolean(aiJob || facePlacement) || (custom && !aiPrompt.value.trim());
  aiGenerate.querySelector('span').textContent = aiJob ? 'Generating…' : 'Generate';
  aiCancel.hidden = !aiJob;

  let message = aiMessage;
  if (!message && !ready) {
    if (aiAvailability === undefined) message = 'Checking setup…';
    else if (!aiAvailability) message = 'Start the local app with npm run dev to use AI Styles.';
    else if (cloud) message = 'Add your account ID and API token to .env.local and restart PhotoTouch.';
    else message = 'Run npm install and npm run setup:anime to install the local model.';
  }
  const status = byId('ai-status');
  status.textContent = message;
  status.hidden = !message;
}

function cancelAi() {
  if (!aiJob) return;
  aiJob.abort();
  aiJob = undefined;
  aiMessage = '';
  refreshAi();
}

async function generateAi(event) {
  event.preventDefault();
  if (aiGenerate.disabled) return;
  const job = new AbortController();
  aiJob = job;
  aiMessage = '';
  showNotice();
  refreshAi();
  const cloud = aiEngine.value === 'cloudflare';
  const custom = aiStyle.value === 'custom';
  const style = custom ? aiPrompt.value.trim() : aiStyle.value;
  const name = cloud ? 'FLUX.2 · ' + aiStyle.selectedOptions[0].textContent : 'AnimeGANv2';
  try {
    const generated = cloud
      ? await renderCloudflare(photo.image, style, { signal: job.signal, face: faceRegion })
      : await renderAnime(photo.image, job.signal);
    if (job !== aiJob) return;
    const artwork = cloud ? restoreFace(photo.image, generated, faceRegion) : generated;
    aiJob = undefined;
    selectEffect({ id: cloud ? 'flux-2' : 'animeganv2', name, artwork, generated: cloud ? generated : undefined });
  } catch (error) {
    if (job !== aiJob) return;
    aiMessage = error.name === 'TimeoutError' ? 'Generation timed out. Try a smaller photo.' : error.message;
  } finally {
    if (job === aiJob) aiJob = undefined;
    refreshAi();
  }
}

async function toggleAi() {
  const open = aiPanel.hidden;
  if (!open) finishFacePlacement(false, false);
  aiToggle.setAttribute('aria-pressed', String(open));
  aiPanel.hidden = !open;
  categories.hidden = open;
  filters.hidden = open;
  filters.parentElement.scrollTo(0, 0);
  if (open) {
    refreshAi();
    aiAvailability = await getAiAvailability().catch(() => null);
    refreshAi();
  }
}

function updateSplit() {
  const value = Number(split.value);
  preview.style.setProperty('--split', value + '%');
  preview.dataset.near = value < 15 ? 'left' : value > 85 ? 'right' : '';
  split.setAttribute('aria-valuetext', value + '% original');
}

async function renderThumbnails() {
  if (creatingThumb || !thumbnailPixels) return;
  const effect = [...thumbsInView].find((item) => cardsByEffect.get(item).dataset.version !== String(photoVersion));
  if (!effect) return;
  creatingThumb = true;
  const version = photoVersion;
  const card = cardsByEffect.get(effect);
  try {
    const pixels = await renderer.render(thumbnailPixels, { effect, strength: 1 });
    if (version === photoVersion) {
      card.querySelector('canvas').getContext('2d').putImageData(pixels, 0, 0);
      card.dataset.version = String(version);
    }
  } catch {
    // A thumbnail failure should leave its filter selectable.
    if (version === photoVersion) card.dataset.version = String(version);
  } finally {
    creatingThumb = false;
    void renderThumbnails();
  }
}

const intersection = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    const effect = photoEffects[Number(entry.target.dataset.index)];
    if (entry.isIntersecting) thumbsInView.add(effect);
    else thumbsInView.delete(effect);
  }
  void renderThumbnails();
}, { root: filters.parentElement, rootMargin: '100px' });

for (const [index, effect] of photoEffects.entries()) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'filter-card';
  button.dataset.index = String(index);
  button.setAttribute('aria-pressed', String(effect === selected));
  button.innerHTML = '<canvas width="150" height="102" aria-hidden="true"></canvas><span class="filter-title"></span><span class="filter-check" aria-hidden="true"><svg class="icon"><use href="#icon-check"/></svg></span>';
  button.querySelector('.filter-title').textContent = effect.name;
  button.addEventListener('click', () => { if (effect !== selected) selectEffect(effect); });
  filters.append(button);
  cardsByEffect.set(effect, button);
  intersection.observe(button);
}

async function openPhoto(url, name, isSample) {
  const version = ++loadVersion;
  cancelAi();
  finishFacePlacement(false, false);
  showNotice();
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    if (version !== loadVersion) return;
    const [width, height] = fit(image.naturalWidth, image.naturalHeight, 1440, 1_500_000);
    const source = photoData(image, width, height);
    const thumbnail = photoData(image, 150, 102, true);
    for (const canvas of [sourceCanvas, resultCanvas, effectCanvas]) {
      canvas.width = width;
      canvas.height = height;
    }
    photo = { image, width: image.naturalWidth, height: image.naturalHeight, name };
    faceRegion = undefined;
    stage.toggleAttribute('data-portrait', photo.height > photo.width);
    previewPixels = source;
    thumbnailPixels = thumbnail;
    ++photoVersion;
    for (const card of cardsByEffect.values()) {
      card.querySelector('canvas').getContext('2d').putImageData(thumbnail, 0, 0);
    }
    sourceContext.putImageData(previewPixels, 0, 0);
    byId('filename').textContent = name;
    byId('filename').title = name;
    byId('dimensions').textContent = photo.width + ' × ' + photo.height;
    byId('empty-stage').hidden = true;
    preview.hidden = false;
    compareButton.disabled = false;
    exportButton.disabled = exporting;
    sampleButton.hidden = isSample;
    split.value = 38;
    updateSplit();
    setStageSize();
    if (selected.artwork) selectEffect(effects[0]);
    else void updatePreview();
    refreshAi();
    void renderThumbnails();
  } catch {
    if (version !== loadVersion) return;
    byId('empty-message').textContent = 'Drop a photo here';
    showNotice(isSample ? 'Could not load the sample photo.' : 'Could not open this image. Try a JPEG, PNG, WebP, or AVIF file.');
  }
}

async function openFile(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    await openPhoto(url, file.name, false);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function openSample() {
  void openPhoto(sample.href, 'dolomites.webp', true);
}

function setExportMenu(open) {
  exportButton.setAttribute('aria-expanded', String(open));
  exportOptions.hidden = !open;
}

async function exportPhoto(type) {
  if (!photo || exporting || facePlacement) return;
  exporting = true;
  setExportMenu(false);
  exportButton.focus();
  exportButton.disabled = true;
  exportButton.querySelector('span').textContent = 'Exporting…';
  showNotice();
  const { image, name, width, height } = photo;
  const effect = selected;
  const amount = Number(strength.value) / 100;
  try {
    const artwork = effect.artwork;
    const [exportWidth, exportHeight] = artwork && amount > 0
      ? [artwork.width, artwork.height]
      : fit(width, height, 4096, 12_000_000);
    const canvas = Object.assign(document.createElement('canvas'), { width: exportWidth, height: exportHeight });
    const context = canvas.getContext('2d');
    if (artwork) {
      compositeArtwork(context, image, artwork, amount);
    } else {
      const pixels = await renderer.render(photoData(image, exportWidth, exportHeight), { effect, strength: amount });
      context.putImageData(pixels, 0, 0);
    }
    if (type === 'image/jpeg') {
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#fff';
      context.fillRect(0, 0, exportWidth, exportHeight);
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.93));
    if (!blob) throw new Error('Image encoding failed');
    const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1];
    const base = name.replace(/\.[^.]+$/, '') || 'photo';
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = base + '-' + effect.id + '.' + extension;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  } catch {
    showNotice('Could not export the photo. Try again with a different format.');
  } finally {
    exporting = false;
    exportButton.disabled = Boolean(facePlacement);
    exportButton.querySelector('span').textContent = 'Export';
  }
}

categories.addEventListener('click', (event) => {
  const button = event.target.closest('[data-category]');
  if (!button || button.dataset.category === category) return;
  category = button.dataset.category;
  for (const item of categories.children) item.setAttribute('aria-pressed', String(item === button));
  for (const [effect, card] of cardsByEffect) card.hidden = category !== 'All' && effect.category !== category;
  filters.parentElement.scrollTo(0, 0);
});

aiToggle.addEventListener('click', toggleAi);
aiPanel.addEventListener('submit', generateAi);
aiCancel.addEventListener('click', cancelAi);
aiEngine.addEventListener('change', () => {
  finishFacePlacement(false, false);
  aiMessage = '';
  refreshAi();
});
aiStyle.addEventListener('change', refreshAi);
aiPrompt.addEventListener('input', refreshAi);
protectFaceButton.addEventListener('click', () => beginFacePlacement('source', protectFaceButton));
alignFaceButton.addEventListener('click', () => beginFacePlacement('target', alignFaceButton));
clearFaceButton.addEventListener('click', () => {
  faceRegion = undefined;
  if (selected.generated) delete selected.faceTarget;
  applyFaceRegion();
  drawPreview();
  refreshAi();
  protectFaceButton.focus();
});
byId('face-apply').addEventListener('click', () => finishFacePlacement(true));
byId('face-cancel').addEventListener('click', () => finishFacePlacement(false));
faceSelection.addEventListener('pointerdown', (event) => {
  if (!facePlacement || event.button !== 0 || facePlacement.pointer !== undefined) return;
  facePlacement.pointer = event.pointerId;
  facePlacement.anchor = facePoint(event);
  faceSelection.setPointerCapture(event.pointerId);
});
faceSelection.addEventListener('pointermove', (event) => {
  if (!facePlacement || facePlacement.pointer !== event.pointerId) return;
  const point = facePoint(event);
  const { anchor } = facePlacement;
  if (Math.abs(point.x - anchor.x) < 0.018 || Math.abs(point.y - anchor.y) < 0.018) return;
  facePlacement.region = dragFaceRegion(anchor, point);
  updateFaceOutline(facePlacement.region);
});
faceSelection.addEventListener('lostpointercapture', (event) => {
  if (facePlacement?.pointer === event.pointerId) delete facePlacement.pointer;
});
faceSelection.addEventListener('keydown', (event) => {
  if (!facePlacement) return;
  if (event.key === 'Enter' || event.key === 'Escape') {
    event.preventDefault();
    finishFacePlacement(event.key === 'Enter');
    return;
  }
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const direction = directions[event.key];
  if (!direction) return;
  event.preventDefault();
  const [x, y] = direction;
  facePlacement.region = moveFaceRegion(facePlacement.region, x * 0.01, y * 0.01, event.shiftKey);
  updateFaceOutline(facePlacement.region);
});
byId('open-photo').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  void openFile(fileInput.files[0]);
  fileInput.value = '';
});
sampleButton.addEventListener('click', openSample);
byId('reset-button').addEventListener('click', () => selectEffect(original));
strength.addEventListener('input', () => {
  refreshStrength();
  scheduleDraw();
});
compareButton.addEventListener('click', () => {
  const active = compareButton.getAttribute('aria-pressed') !== 'true';
  compareButton.setAttribute('aria-pressed', String(active));
  preview.dataset.compare = String(active);
});
split.addEventListener('input', updateSplit);
exportButton.addEventListener('click', () => {
  setExportMenu(exportOptions.hidden);
  if (!exportOptions.hidden) exportOptions.querySelector('button').focus();
});
exportOptions.addEventListener('click', (event) => {
  if (event.target.dataset.format) void exportPhoto(event.target.dataset.format);
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('.export-control')) setExportMenu(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && facePlacement) {
    finishFacePlacement(false);
    return;
  }
  if (event.key === 'Escape' && !exportOptions.hidden) {
    setExportMenu(false);
    exportButton.focus();
  }
});

let dragDepth = 0;
window.addEventListener('dragover', (event) => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
});
window.addEventListener('drop', (event) => {
  if (event.dataTransfer.files.length) event.preventDefault();
  dragDepth = 0;
  delete stage.dataset.dropping;
});
stage.addEventListener('dragenter', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  stage.dataset.dropping = '';
  dragDepth++;
});
stage.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) delete stage.dataset.dropping;
});
stage.addEventListener('drop', (event) => {
  if (event.dataTransfer.files.length) void openFile(event.dataTransfer.files[0]);
});

new ResizeObserver(setStageSize).observe(stage);
openSample();
