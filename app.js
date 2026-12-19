import { inspectImage, stripMetadata, buildFilename } from './inspect.js';
import { formatBytes } from './lib.js';

const MAX_BYTES = 50 * 1024 * 1024;
const $ = (sel, root = document) => root.querySelector(sel);

const dropzone = $('#dropzone');
const fileInput = $('#file-input');
const errorBox = $('#error');
const statusLine = $('#status');
const resultSection = $('#result');
const resultContent = $('#result-content');
const sampleCamera = $('#sample-camera');
const sampleAi = $('#sample-ai');

const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let busy = false;
let current = null;
let previewUrl = null;

const VERDICT_NOTES = {
  ai: 'The file’s own metadata contains markers associated with AI generation or synthetic media. Strong clue, not proof: metadata can be added or stripped by anyone.',
  provenance: 'A C2PA / Content Credentials container marker is present, but Traceframe does not verify signatures. Validate it with a C2PA verifier before relying on it.',
  empty: 'No readable metadata was found. That is common after social-media re-encoding or stripping, and says nothing about whether the image is real or AI-generated.',
  none: 'No AI-generation markers were found in readable metadata. The file may still be AI-generated, edited, or real; missing markers are not proof.'
};

const ICONS = {
  pin: '<path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="9" r="2.4" fill="currentColor"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 10V8a4 4 0 0 1 8 0v2" fill="none" stroke="currentColor" stroke-width="1.7"/>'
};

const MIME = {
  jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  avif: 'image/avif', heic: 'image/heic', isobmff: 'application/octet-stream'
};

const PRIORITY_KEYS = [
  'Make', 'Model', 'LensModel', 'Lens', 'DateTimeOriginal', 'CreateDate', 'ModifyDate',
  'Software', 'CreatorTool', 'DigitalSourceType', 'Artist', 'Copyright', 'Description',
  'ImageDescription', 'latitude', 'longitude', 'GPSLatitude', 'GPSLatitudeRef',
  'GPSLongitude', 'GPSLongitudeRef', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength'
];

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
}

function svgIcon(name, size = 18, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  svg.innerHTML = ICONS[name];
  return svg;
}

function setStatus(message) {
  statusLine.textContent = message;
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  setStatus(message);
}

function clearError() {
  errorBox.hidden = true;
  errorBox.textContent = '';
}

function setBusy(state) {
  busy = state;
  dropzone.classList.toggle('is-loading', state);
  dropzone.setAttribute('aria-busy', state ? 'true' : 'false');
  sampleCamera.disabled = state;
  sampleAi.disabled = state;
}

function clearResults() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  current = null;
  resultSection.hidden = true;
  resultContent.replaceChildren();
}

function shortDate(value) {
  if (!value) return '';
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]} UTC` : String(value);
}

function fmtDims(dims) {
  return dims ? `${dims.w} × ${dims.h} px` : null;
}

function uniqueTitles(list) {
  return [...new Set(list.map((item) => item.title))];
}

function orderedRows(rows) {
  const score = (key) => {
    const index = PRIORITY_KEYS.findIndex((prior) => prior.toLowerCase() === String(key).toLowerCase());
    return index === -1 ? 999 : index;
  };
  return rows
    .map((row, index) => ({ ...row, _index: index }))
    .sort((a, b) => score(a.key) - score(b.key) || a._index - b._index)
    .map(({ _index, ...row }) => row);
}

async function getDimensions(bytes, report) {
  try {
    if ('createImageBitmap' in window) {
      const blob = new Blob([bytes], { type: MIME[report.format] || 'application/octet-stream' });
      const bitmap = await createImageBitmap(blob);
      const dims = { w: bitmap.width, h: bitmap.height };
      if (typeof bitmap.close === 'function') bitmap.close();
      if (dims.w && dims.h) return dims;
    }
  } catch {
    // Fall through to metadata dimensions; the browser may not decode this format.
  }
  const tags = report.tags || {};
  for (const [wKey, hKey] of [['ImageWidth', 'ImageHeight'], ['ExifImageWidth', 'ExifImageHeight'], ['PixelXDimension', 'PixelYDimension']]) {
    if (tags[wKey] && tags[hKey]) {
      const w = Number(tags[wKey]);
      const hVal = Number(tags[hKey]);
      if (w > 0 && hVal > 0) return { w, h: hVal };
    }
  }
  return null;
}

function signalCard({ label, value, detail, tone }) {
  return h('div', { class: `signal ${tone || 'is-muted'}` },
    h('span', { class: 'signal-label' }, label),
    h('strong', { class: 'signal-value' }, value),
    detail ? h('span', { class: 'signal-detail' }, detail) : null
  );
}

function metaRow(row) {
  return h('div', { class: 'meta-row' },
    h('dt', {}, row.key),
    h('dd', {}, row.value)
  );
}

function rowList(rows) {
  return h('dl', { class: 'meta-list' }, rows.map(metaRow));
}

function buildVerdict(report) {
  return h('section', { class: `verdict state-${report.summary.state}` },
    h('p', { class: 'verdict-kicker' }, 'Assessment'),
    h('h3', { class: 'verdict-title' }, report.summary.label),
    h('p', { class: 'verdict-note' }, VERDICT_NOTES[report.summary.state] || VERDICT_NOTES.none)
  );
}

function buildSignals(report) {
  const aiCount = report.aiSignals.length;
  const editorNames = uniqueTitles(report.editorSignals);
  const cameraName = report.camera ? [report.camera.make, report.camera.model].filter(Boolean).join(' ') || 'Present' : '';
  const cameraDetail = report.camera
    ? [report.camera.lens, report.camera.captured ? `captured ${shortDate(report.camera.captured)}` : '', report.camera.settings].filter(Boolean).join(' · ') || 'EXIF capture fields'
    : 'No EXIF camera fields';
  const editValue = editorNames.length
    ? editorNames.slice(0, 2).join(', ') + (editorNames.length > 2 ? ` +${editorNames.length - 2}` : '')
    : 'None found';
  const editDetail = editorNames.length
    ? 'Software / CreatorTool tags'
    : report.software ? `Software tag: ${report.software} (not a known editor)` : 'No editor tags';

  return h('div', { class: 'signal-grid' },
    signalCard({
      label: 'AI markers',
      value: aiCount ? `${aiCount} found` : 'None found',
      detail: aiCount ? report.aiSignals[0].title : 'In readable metadata',
      tone: aiCount ? 'is-warn' : 'is-muted'
    }),
    signalCard({
      label: 'Camera data',
      value: report.camera ? cameraName : 'None found',
      detail: cameraDetail,
      tone: report.camera ? 'is-teal' : 'is-muted'
    }),
    signalCard({
      label: 'Edit tags',
      value: editValue,
      detail: editDetail,
      tone: editorNames.length ? 'is-teal' : 'is-muted'
    }),
    signalCard({
      label: 'Location',
      value: report.gps ? `${report.gps.lat.toFixed(3)}, ${report.gps.lon.toFixed(3)}` : 'Not present',
      detail: report.gps ? 'GPS coordinates embedded' : 'No GPS in readable metadata',
      tone: report.gps ? 'is-warn' : 'is-muted'
    }),
    signalCard({
      label: 'Provenance',
      value: report.c2pa ? 'Container found' : 'None found',
      detail: report.c2pa ? 'C2PA marker: not signature-verified' : 'No C2PA marker detected',
      tone: report.c2pa ? 'is-teal' : 'is-muted'
    })
  );
}

function buildAIPanel(report) {
  const count = report.aiSignals.length;
  const content = count
    ? h('ul', { class: 'findings' }, report.aiSignals.map((signal) =>
        h('li', { class: 'finding' },
          h('p', { class: 'finding-title' }, signal.title),
          h('p', { class: 'finding-detail' }, signal.detail),
          h('span', { class: 'finding-source' }, `source: ${signal.source}`)
        )
      ))
    : h('p', { class: 'empty-note' }, 'No AI-generation markers were found in readable metadata. This does not prove the image is real or ungenerated: most AI tools omit markers and platforms strip them.');

  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' },
      h('h3', {}, 'AI and synthetic signals'),
      h('span', { class: 'count' }, count ? `${count} found` : 'None found')
    ),
    content
  );
}

function buildGpsCard(gps) {
  if (!gps) return null;
  const lat = Number(gps.lat);
  const lon = Number(gps.lon);
  const url = `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=15/${lat.toFixed(5)}/${lon.toFixed(5)}`;
  return h('div', { class: 'gps-card' },
    svgIcon('pin', 20, 'gps-icon'),
    h('div', {},
      h('p', { class: 'gps-title' }, 'Exact location embedded'),
      h('p', { class: 'gps-coords' }, `${lat.toFixed(5)}, ${lon.toFixed(5)}`)
    ),
    h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Open in OpenStreetMap')
  );
}

function buildMetadataPanel(report) {
  const rows = orderedRows(report.rows);
  const visible = rows.slice(0, 10);
  const rest = rows.slice(10);

  const chunks = [];
  if (report.gps) chunks.push(buildGpsCard(report.gps));
  if (report.c2pa) {
    chunks.push(h('div', { class: 'c2pa-note' },
      h('strong', {}, 'C2PA / Content Credentials marker'),
      h('p', {}, (report.c2paEvidence && report.c2paEvidence.length ? report.c2paEvidence.join(' ') + ' ' : '') + 'Container only: Traceframe does not verify the signature. Validate it with a C2PA verifier before relying on it.')
    ));
  }

  if (rows.length) {
    chunks.push(rowList(visible));
    if (rest.length) {
      chunks.push(h('details', { class: 'more-tags' },
        h('summary', {}, `Show all ${rows.length} metadata fields`),
        rowList(rest)
      ));
    }
  } else {
    chunks.push(h('p', { class: 'empty-note' }, 'No readable EXIF, XMP, IPTC or JFIF fields were found in this file.'));
  }

  if (report.pngTexts.length) {
    chunks.push(h('details', { class: 'text-chunks' },
      h('summary', {}, `PNG text chunks (${report.pngTexts.length})`),
      report.pngTexts.map((chunk) => h('div', { class: 'text-chunk' },
        h('span', { class: 'chunk-key' }, chunk.key || '(no key)'),
        h('pre', {}, chunk.text.length > 4000 ? `${chunk.text.slice(0, 4000)}…` : chunk.text)
      ))
    ));
  }

  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' },
      h('h3', {}, 'Embedded metadata'),
      h('span', { class: 'count' }, `${rows.length} field${rows.length === 1 ? '' : 's'}`)
    ),
    chunks
  );
}

async function runStrip(bytes, report, button, statusEl) {
  if (busy) return;
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Building clean file…';
  statusEl.classList.remove('is-error');
  statusEl.textContent = '';
  try {
    const clean = stripMetadata(bytes, report.format);
    const blob = new Blob([clean], { type: MIME[report.format] });
    const filename = buildFilename(report.name, report.format);
    const url = URL.createObjectURL(blob);
    const link = h('a', { href: url, download: filename, style: 'display:none' });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);

    const after = await inspectImage(clean, { name: filename });
    const removed = bytes.length - clean.length;
    const cleanOfSignals = after.aiSignals.length === 0 && !after.camera && !after.gps &&
      !after.c2pa && after.pngTexts.length === 0 && after.comments.length === 0;
    statusEl.textContent = cleanOfSignals
      ? `Saved ${filename}. Removed ${formatBytes(Math.max(removed, 0))} of metadata; verified that no camera, location, AI-marker, provenance or text metadata remains.`
      : `Saved ${filename}. Removed ${formatBytes(Math.max(removed, 0))}; some non-identifying fields (for example color or profile data) stay in the file.`;
    setStatus(`Clean file downloaded: ${filename}`);
  } catch (err) {
    statusEl.classList.add('is-error');
    statusEl.textContent = `Could not clean this file: ${err.message || err}`;
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
}

function buildSidePanel(bytes, report, dims) {
  previewUrl = URL.createObjectURL(new Blob([bytes], { type: MIME[report.format] || 'application/octet-stream' }));
  const image = h('img', { src: previewUrl, alt: `Preview of ${report.name}` });
  const frame = h('div', { class: 'preview-frame' }, image);
  image.addEventListener('error', () => {
    frame.replaceChildren(h('p', { class: 'preview-missing' }, 'Preview is not available in this browser for this format. Metadata was still read locally.'));
  });

  const facts = h('dl', { class: 'file-facts' },
    h('dt', {}, 'Format'), h('dd', {}, report.formatLabel),
    h('dt', {}, 'Size'), h('dd', {}, report.sizeLabel),
    dims ? [h('dt', {}, 'Dimensions'), h('dd', {}, fmtDims(dims))] : null,
    h('dt', {}, 'Metadata'), h('dd', {}, report.metadataEmpty ? 'None found' : `${report.rows.length} fields`)
  );

  const stripBox = h('div', { class: 'strip-box' });
  if (report.strippable) {
    const ext = report.format === 'jpeg' ? 'JPEG' : 'PNG';
    const statusEl = h('p', { class: 'strip-status', role: 'status' });
    const button = h('button', { class: 'btn', type: 'button', id: 'strip-btn' }, `Download clean ${ext}`);
    button.addEventListener('click', () => runStrip(bytes, report, button, statusEl));
    stripBox.append(
      h('h3', {}, 'Clean this file'),
      h('p', {}, 'Lossless metadata strip: EXIF, XMP, IPTC, comments and provenance chunks are removed; pixel data is copied unchanged.'),
      button,
      statusEl
    );
  } else {
    stripBox.append(
      h('h3', {}, 'Clean this file'),
      h('p', { class: 'strip-unavailable' }, `Lossless stripping is not available for ${report.formatLabel} yet. This file is read-only here and will not be re-encoded.`)
    );
  }

  return h('aside', { class: 'report-side' },
    h('section', { class: 'panel preview-panel' },
      frame,
      facts,
      stripBox,
      h('p', { class: 'privacy-mini' }, svgIcon('lock', 15), 'Processed on this device. Nothing was uploaded.')
    )
  );
}

function renderReport(bytes, report, dims) {
  const head = h('div', { class: 'report-head' },
    h('div', {},
      h('p', { class: 'kicker' }, 'Local report'),
      h('h2', { class: 'report-title' }, 'Image report'),
      h('p', { class: 'report-file' },
        h('span', { class: 'mono' }, report.name),
        ` · ${report.formatLabel} · ${report.sizeLabel}${dims ? ` · ${fmtDims(dims)}` : ''}`
      )
    ),
    h('button', {
      class: 'btn btn-ghost', type: 'button',
      onclick: () => { if (!busy) fileInput.click(); }
    }, 'Inspect another image')
  );

  const main = h('div', { class: 'report-main' },
    buildVerdict(report),
    buildSignals(report),
    buildAIPanel(report),
    buildMetadataPanel(report)
  );

  resultContent.replaceChildren(head, h('div', { class: 'report-grid' }, main, buildSidePanel(bytes, report, dims)));
  resultSection.hidden = false;
  resultSection.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}

async function analyzeBytes(bytes, name) {
  clearResults();
  const report = await inspectImage(bytes, { name });
  if (report.format === 'unknown' || report.format === 'isobmff') {
    const err = new Error('That file does not look like a supported image. Try a JPEG, PNG, WebP, AVIF or HEIC image.');
    err.userFacing = true;
    throw err;
  }
  const dims = await getDimensions(bytes, report);
  current = { bytes, report, dims };
  renderReport(bytes, report, dims);
  setStatus(`Report ready. ${report.summary.label}.`);
}

async function processFile(file) {
  if (busy) return;
  clearError();
  if (!file) return;
  if (file.size === 0) {
    showError('That file is empty. Choose an image file.');
    return;
  }
  if (file.size > MAX_BYTES) {
    showError(`That file is ${formatBytes(file.size)}. Traceframe reads images up to 50 MB.`);
    return;
  }
  setBusy(true);
  setStatus('Reading metadata locally…');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await analyzeBytes(bytes, file.name || 'image');
  } catch (err) {
    clearResults();
    showError(err && err.userFacing ? err.message : `Could not read that file: ${err && err.message ? err.message : err}`);
  } finally {
    setBusy(false);
  }
}

async function loadSample(kind) {
  if (busy) return;
  clearError();
  setBusy(true);
  setStatus('Loading sample image…');
  try {
    const path = kind === 'camera' ? 'samples/camera-sample.jpg' : 'samples/ai-sample.png';
    const response = await fetch(path, { cache: 'force-cache' });
    if (!response.ok) throw new Error(`Sample request returned ${response.status}.`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    await analyzeBytes(bytes, path.split('/').pop());
  } catch (err) {
    clearResults();
    showError('Could not load the sample here. If you opened this file directly, serve the folder with a local web server (for example: python3 -m http.server) or drop an image from your device.');
  } finally {
    setBusy(false);
  }
}

function init() {
  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (file) processFile(file);
  });

  dropzone.addEventListener('click', (event) => {
    if (busy || event.target === fileInput) return;
    fileInput.click();
  });
  dropzone.addEventListener('keydown', (event) => {
    if (busy) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
    }
  });

  for (const evt of ['dragenter', 'dragover']) {
    dropzone.addEventListener(evt, (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!busy) dropzone.classList.add('drag');
    });
  }
  dropzone.addEventListener('dragleave', (event) => {
    if (!dropzone.contains(event.relatedTarget)) dropzone.classList.remove('drag');
  });
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    event.stopPropagation();
    dropzone.classList.remove('drag');
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) processFile(file);
  });
  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => event.preventDefault());

  sampleCamera.addEventListener('click', () => loadSample('camera'));
  sampleAi.addEventListener('click', () => loadSample('ai'));

  const demo = new URLSearchParams(window.location.search).get('demo');
  if (demo === 'ai' || demo === 'camera') loadSample(demo);
}

init();
