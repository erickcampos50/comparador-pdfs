import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { setupCaptureSelection } from './capture-selection.js';
import { registerCapture, setupReportCaptures } from './report-captures.js';
import './style.css';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/* -------------------------------------------------------------------------- */
/*                                   helpers                                  */
/* -------------------------------------------------------------------------- */

const $ = (id) => document.getElementById(id);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const finite = (n, fallback = 0) => (Number.isFinite(Number(n)) ? Number(n) : fallback);
const pad2 = (n) => String(n).padStart(2, '0');

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMm(points) {
  const mm = (points * 25.4) / 72;
  const abs = Math.abs(mm);
  const digits = abs >= 100 ? 0 : 1;
  return `${mm >= 0 ? '' : '−'}${abs.toFixed(digits).replace('.', ',')}`;
}

function readJSON(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage indisponível: o app continua funcionando sem persistir */
  }
}

function debounce(fn, wait) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.flush = (...args) => {
    clearTimeout(timer);
    fn(...args);
  };
  return wrapped;
}

function makeElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgIcon(name, className = 'icon') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

function randomId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `a-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function findAnnotation(id) {
  for (const docId of ['A', 'B']) {
    const found = state.annotations[docId].find((ann) => ann.id === id);
    if (found) return found;
  }
  return null;
}

function annotationLabel(ann) {
  return `${ann.doc}${ann.seq}`;
}

// Ink comparison uses multiply, with an independent display-only filter per PDF.
const INK_MODES = new Map([
  ['ink-b', ['gray', 'red']],
  ['ink-a', ['red', 'gray']],
  ['ink-both', ['blue', 'red']],
]);
const BLENDS = new Set(['normal', 'multiply', 'screen', 'difference', ...INK_MODES.keys()]);
const COLORS = new Set(['#f5c542', '#ff6b6b', '#4ade80', '#60a5fa', '#c084fc']);
const MAX_CANVAS_PIXELS = 42_000_000;
const MAX_CANVAS_SIDE = 8_192;
const MAX_SCROLL_EXTENT = 16_000_000;

/* -------------------------------------------------------------------------- */
/*                                    DOM                                     */
/* -------------------------------------------------------------------------- */

const els = {
  app: $('app'),
  workspace: $('workspace'),
  sideView: $('sideView'),
  overlayView: $('overlayView'),
  modeSideBtn: $('modeSideBtn'),
  modeOverlayBtn: $('modeOverlayBtn'),
  modeHint: $('modeHint'),
  syncBtn: $('syncBtn'),
  anchorChip: $('anchorChip'),
  anchorChipText: $('anchorChipText'),
  clearAnchorBtn: $('clearAnchorBtn'),
  calibBar: $('calibBar'),
  calibTitle: $('calibTitle'),
  calibText: $('calibText'),
  calibHint: $('calibHint'),
  calibCancel: $('calibCancel'),
  calibPageA: $('calibPageA'),
  calibPageB: $('calibPageB'),
  calibTotalA: $('calibTotalA'),
  calibTotalB: $('calibTotalB'),
  calibrateBtn: $('calibrateBtn'),
  prevPage: $('prevPage'),
  nextPage: $('nextPage'),
  pageInput: $('pageInput'),
  pageTotal: $('pageTotal'),
  zoomOut: $('zoomOut'),
  zoomIn: $('zoomIn'),
  zoomLabel: $('zoomLabel'),
  fitBtn: $('fitBtn'),
  sidebar: $('sidebar'),
  sidebarToggle: $('sidebarToggle'),
  sidebarClose: $('sidebarClose'),
  hideMenusBtn: $('hideMenusBtn'),
  floatingMenuActions: $('floatingMenuActions'),
  showMenusBtn: $('showMenusBtn'),
  focusAnnotationsBtn: $('focusAnnotationsBtn'),
  annoCount: $('annoCount'),
  annoList: $('annoList'),
  annoEmpty: $('annoEmpty'),
  annotateBtn: $('annotateBtn'),
  annotateHint: $('annotateHint'),
  targetRow: $('targetRow'),
  palette: $('palette'),
  exportBtn: $('exportBtn'),
  importBtn: $('importBtn'),
  importInput: $('importInput'),
  rubber: $('rubber'),
  toast: $('toast'),
  helpBtn: $('helpBtn'),
  helpDialog: $('helpDialog'),
  helpClose: $('helpClose'),
  reportDialog: $('reportDialog'),
  overlayViewport: $('overlayViewport'),
  overlayStage: $('overlayStage'),
  overlayEmpty: $('overlayEmpty'),
  overlayEmptyA: $('overlayEmptyA'),
  overlayEmptyB: $('overlayEmptyB'),
  overlayPageInfo: $('overlayPageInfo'),
  overlayPageA: $('overlayPageA'),
  overlayPageB: $('overlayPageB'),
  overlayCanvasA: $('overlayCanvasA'),
  overlayCanvasB: $('overlayCanvasB'),
  canvasLayerA: $('canvasLayerA'),
  canvasLayerB: $('canvasLayerB'),
  overlayAnnoA: $('overlayAnnoA'),
  overlayAnnoB: $('overlayAnnoB'),
  layerNameA: $('layerNameA'),
  layerNameB: $('layerNameB'),
  layerStateA: $('layerStateA'),
  layerStateB: $('layerStateB'),
  focusA: $('focusA'),
  focusB: $('focusB'),
  eyeA: $('eyeA'),
  eyeB: $('eyeB'),
  opacityA: $('opacityA'),
  opacityB: $('opacityB'),
  opacityAVal: $('opacityAVal'),
  opacityBVal: $('opacityBVal'),
  blendSelect: $('blendSelect'),
  moveBBtn: $('moveBBtn'),
  offsetReadout: $('offsetReadout'),
  alignBtn: $('alignBtn'),
  matchWidthBtn: $('matchWidthBtn'),
  resetGeometryBtn: $('resetGeometryBtn'),
  slotA: $('slotA'),
  slotB: $('slotB'),
  slotNameA: $('slotNameA'),
  slotNameB: $('slotNameB'),
  slotMetaA: $('slotMetaA'),
  slotMetaB: $('slotMetaB'),
  fileInputA: $('fileInputA'),
  fileInputB: $('fileInputB'),
  paneNameA: $('paneNameA'),
  paneNameB: $('paneNameB'),
  paneMetaA: $('paneMetaA'),
  paneMetaB: $('paneMetaB'),
  anchorNoteA: $('anchorNoteA'),
  anchorNoteB: $('anchorNoteB'),
  scrollA: $('scrollA'),
  scrollB: $('scrollB'),
  pagesA: $('pagesA'),
  pagesB: $('pagesB'),
  emptyA: $('emptyA'),
  emptyB: $('emptyB'),
  loadingA: $('loadingA'),
  loadingB: $('loadingB'),
};

/* -------------------------------------------------------------------------- */
/*                                   state                                    */
/* -------------------------------------------------------------------------- */

const UI_KEY = 'parpdf:ui:v1';
const uiSettings = readJSON(UI_KEY) || {};
const emptyAnnoHTML = els.annoEmpty.outerHTML;

const state = {
  mode: uiSettings.mode === 'overlay' ? 'overlay' : 'side',
  zoom: 1,
  fitWidth: true,
  sync: uiSettings.sync !== false,
  sidebarOpen: uiSettings.sidebarOpen !== false,
  menusHidden: false,
  focusAnnotationsOpen: false,
  page: 0,
  pageDelta: 0,
  anchor: null,
  tool: 'select',
  activeDoc: 'A',
  color: COLORS.has(uiSettings.color) ? uiSettings.color : '#f5c542',
  selectedId: null,
  calibrating: null,
  draggingB: null,
  panning: null,
  drawing: null,
  annotations: { A: [], B: [] },
  annotationSeq: { A: 0, B: 0 },
  overlay: {
    opacityA: clamp(finite(uiSettings.opacityA, 55), 0, 100) / 100,
    opacityB: clamp(finite(uiSettings.opacityB, 55), 0, 100) / 100,
    blend: BLENDS.has(uiSettings.blend) ? uiSettings.blend : 'multiply',
    visibleA: true,
    visibleB: true,
    offsetX: 0,
    offsetY: 0,
    moveB: false,
  },
  toastTimer: null,
  savePairSoon: debounce(() => savePairNow(), 350),
  saveAnnotationsSoon: debounce(() => saveAnnotationsNow(), 300),
};

function createDocState(id) {
  const storedRotation = Number(uiSettings[`rotation${id}`]);
  return {
    id,
    pdf: null,
    loadTask: null,
    file: null,
    name: '',
    signature: '',
    numPages: 0,
    rotation: [0, 90, 180, 270].includes(storedRotation) ? storedRotation : 0,
    scale: 1,
    pages: [],
    pageEls: [],
    observer: null,
    loading: false,
    loadToken: 0,
    scrollEl: els[`scroll${id}`],
    pagesEl: els[`pages${id}`],
    emptyEl: els[`empty${id}`],
    loadingEl: els[`loading${id}`],
    overlay: {
      canvas: els[`overlayCanvas${id}`],
      pageEl: els[`overlayPage${id}`],
      layerEl: els[`canvasLayer${id}`],
      annoEl: els[`overlayAnno${id}`],
      pageIndex: -1,
      rotation: null,
      renderedScale: 0,
      renderScale: 0,
      renderToken: 0,
      task: null,
    },
  };
}

const docs = { A: createDocState('A'), B: createDocState('B') };

/* -------------------------- geometria das páginas -------------------------- */

function normalizeRotation(value) {
  const n = Math.round(finite(value, 0) / 90) * 90;
  return ((n % 360) + 360) % 360;
}

function rotationFor(docId) {
  return normalizeRotation(docs[docId]?.rotation);
}

function rotatedPageSize(page, rotation = 0) {
  const rot = normalizeRotation(rotation);
  const swap = rot === 90 || rot === 270;
  return {
    width: swap ? page.height : page.width,
    height: swap ? page.width : page.height,
  };
}

function displayPageSize(docId, pageIndex) {
  const page = docs[docId]?.pages?.[pageIndex];
  if (!page) return { width: 1, height: 1 };
  return rotatedPageSize(page, rotationFor(docId));
}

function displayedToUnrotatedPoint(x, y, rotation = 0) {
  switch (normalizeRotation(rotation)) {
    case 90:
      return { x: y, y: 1 - x };
    case 180:
      return { x: 1 - x, y: 1 - y };
    case 270:
      return { x: 1 - y, y: x };
    default:
      return { x, y };
  }
}

function unrotatedToDisplayedPoint(x, y, rotation = 0) {
  switch (normalizeRotation(rotation)) {
    case 90:
      return { x: 1 - y, y: x };
    case 180:
      return { x: 1 - x, y: 1 - y };
    case 270:
      return { x: y, y: 1 - x };
    default:
      return { x, y };
  }
}

function transformRect(rect, mapPoint) {
  const xs = [];
  const ys = [];
  for (const [x, y] of [
    [rect.x, rect.y],
    [rect.x + rect.w, rect.y],
    [rect.x, rect.y + rect.h],
    [rect.x + rect.w, rect.y + rect.h],
  ]) {
    const point = mapPoint(x, y);
    xs.push(point.x);
    ys.push(point.y);
  }
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    w: Math.max(...xs) - minX,
    h: Math.max(...ys) - minY,
  };
}

function annotationDisplayRect(ann, rotation = rotationFor(ann.doc)) {
  return transformRect(
    { x: ann.x, y: ann.y, w: ann.w, h: ann.h },
    (x, y) => unrotatedToDisplayedPoint(x, y, rotation),
  );
}

function annotationStorageRect(rect, rotation = 0) {
  return transformRect(rect, (x, y) => displayedToUnrotatedPoint(x, y, rotation));
}

function pageRenderScale(docId, pageIndex) {
  const { width, height } = displayPageSize(docId, pageIndex);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  // Keep bitmap limits independent of the page's displayed size.
  return Math.min(
    state.zoom * (docs[docId].scale || 1) * dpr,
    Math.sqrt(MAX_CANVAS_PIXELS / (width * height)),
    MAX_CANVAS_SIDE / Math.max(width, height),
  );
}

function bothLoaded() {
  return Boolean(docs.A.pdf && docs.B.pdf);
}

function anyLoaded() {
  return Boolean(docs.A.pdf || docs.B.pdf);
}

/* -------------------------------------------------------------------------- */
/*                                  storage                                   */
/* -------------------------------------------------------------------------- */

function signatureFor(file) {
  return `${file.name || 'documento'}|${file.size || 0}|${file.lastModified || 0}`;
}

function annotationStorageKey(signature) {
  return `parpdf:doc:v1:${signature}`;
}

function pairStorageKey() {
  if (!docs.A.name || !docs.B.name) return null;
  return `parpdf:pair:v2:${JSON.stringify([docs.A.name, docs.B.name])}`;
}

function legacyPairStorageKey() {
  if (!docs.A.signature || !docs.B.signature) return null;
  return `parpdf:pair:v1:${docs.A.signature}::${docs.B.signature}`;
}

function normalizeStoredAnnotation(raw, docId, numPages) {
  if (!raw || typeof raw !== 'object') return null;
  const x = clamp(finite(raw.x, -1), 0, 1);
  const y = clamp(finite(raw.y, -1), 0, 1);
  const w = clamp(finite(raw.w, 0), 0, 1);
  const h = clamp(finite(raw.h, 0), 0, 1);
  const page = Math.trunc(finite(raw.page, -1));
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || page < 0 || page >= numPages) return null;
  const seq = Math.max(1, Math.trunc(finite(raw.seq, 1)));
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : randomId(),
    doc: docId,
    seq,
    page,
    x: clamp(x, 0, 1 - w),
    y: clamp(y, 0, 1 - h),
    w,
    h,
    color: COLORS.has(raw.color) ? raw.color : '#f5c542',
    note: typeof raw.note === 'string' ? raw.note : '',
    pinned: Boolean(raw.pinned),
    createdAt: finite(raw.createdAt, Date.now()),
  };
}

function loadStoredAnnotations(docId) {
  const doc = docs[docId];
  const stored = readJSON(annotationStorageKey(doc.signature));
  const list = Array.isArray(stored?.annotations) ? stored.annotations : [];
  const normalized = list
    .map((raw) => normalizeStoredAnnotation(raw, docId, doc.numPages))
    .filter(Boolean)
    .sort((a, b) => a.createdAt - b.createdAt);
  state.annotations[docId] = normalized;
  state.annotationSeq[docId] = normalized.reduce((max, ann) => Math.max(max, ann.seq), 0);
}

function saveAnnotationsNow() {
  for (const docId of ['A', 'B']) {
    const doc = docs[docId];
    if (!doc.signature) continue;
    writeJSON(annotationStorageKey(doc.signature), {
      version: 1,
      updatedAt: Date.now(),
      annotations: state.annotations[docId],
    });
  }
}

function savePairNow() {
  const key = pairStorageKey();
  if (!key) return;
  writeJSON(key, {
    version: 2,
    updatedAt: Date.now(),
    page: state.page,
    pageDelta: state.pageDelta,
    anchor: state.anchor,
    overlay: {
      offsetX: state.overlay.offsetX,
      offsetY: state.overlay.offsetY,
      opacityA: state.overlay.opacityA,
      opacityB: state.overlay.opacityB,
      blend: state.overlay.blend,
      visibleA: state.overlay.visibleA,
      visibleB: state.overlay.visibleB,
      scaleA: docs.A.scale,
      scaleB: docs.B.scale,
      rotationA: rotationFor('A'),
      rotationB: rotationFor('B'),
    },
  });
}

function saveUI() {
  writeJSON(UI_KEY, {
    mode: state.mode,
    sync: state.sync,
    sidebarOpen: state.sidebarOpen,
    opacityA: Math.round(state.overlay.opacityA * 100),
    opacityB: Math.round(state.overlay.opacityB * 100),
    blend: state.overlay.blend,
    color: state.color,
    rotationA: rotationFor('A'),
    rotationB: rotationFor('B'),
  });
}

function restorePairSettings() {
  const key = pairStorageKey();
  if (!key) return false;
  const stored = readJSON(key) || readJSON(legacyPairStorageKey());
  if (!stored) return false;

  const anchor =
    stored.anchor &&
    stored.anchor.a &&
    stored.anchor.b &&
    Number.isInteger(stored.anchor.a.page) &&
    Number.isInteger(stored.anchor.b.page)
      ? stored.anchor
      : null;

  if (anchor) {
    const aPage = docs.A.pages[anchor.a.page];
    const bPage = docs.B.pages[anchor.b.page];
    if (aPage && bPage) {
      state.anchor = {
        a: { page: anchor.a.page, x: finite(anchor.a.x), y: finite(anchor.a.y) },
        b: { page: anchor.b.page, x: finite(anchor.b.x), y: finite(anchor.b.y) },
      };
      state.pageDelta = anchor.b.page - anchor.a.page;
    } else {
      state.anchor = null;
      state.pageDelta = 0;
    }
  } else {
    state.anchor = null;
    state.pageDelta = clamp(Math.trunc(finite(stored.pageDelta, 0)), -docs.A.numPages + 1, docs.B.numPages - 1);
  }

  const ov = stored.overlay || {};
  state.overlay.offsetX = finite(ov.offsetX, 0);
  state.overlay.offsetY = finite(ov.offsetY, 0);
  if (Number.isFinite(Number(ov.opacityA))) state.overlay.opacityA = clamp(Number(ov.opacityA), 0, 1);
  if (Number.isFinite(Number(ov.opacityB))) state.overlay.opacityB = clamp(Number(ov.opacityB), 0, 1);
  if (BLENDS.has(ov.blend)) state.overlay.blend = ov.blend;
  if (typeof ov.visibleA === 'boolean') state.overlay.visibleA = ov.visibleA;
  if (typeof ov.visibleB === 'boolean') state.overlay.visibleB = ov.visibleB;
  docs.A.scale = clamp(finite(ov.scaleA, 1), 0.1, 4);
  docs.B.scale = clamp(finite(ov.scaleB, 1), 0.1, 4);
  if ([0, 90, 180, 270].includes(ov.rotationA)) docs.A.rotation = ov.rotationA;
  if ([0, 90, 180, 270].includes(ov.rotationB)) docs.B.rotation = ov.rotationB;
  state.page = clamp(Math.max(0, Math.trunc(finite(stored.page, 0))), 0, pageTotal() - 1);
  if (!readJSON(key)) savePairNow();
  return true;
}


/* -------------------------------------------------------------------------- */
/*                               UI sync helpers                              */
/* -------------------------------------------------------------------------- */

function toast(message, duration = 2800) {
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), duration);
}

function setDocLoading(docId, loading) {
  const doc = docs[docId];
  doc.loading = loading;
  els[`slot${docId}`]?.classList.toggle('is-loading', loading);
  doc.loadingEl?.classList.toggle('hidden', !loading);
}

function updateDocUI(docId) {
  const doc = docs[docId];
  const slot = els[`slot${docId}`];
  const loaded = Boolean(doc.pdf);
  slot.classList.toggle('is-loaded', loaded);
  slot.classList.toggle('is-loading', doc.loading);
  slot.title = loaded ? doc.name : `Abrir ou arrastar o PDF ${docId}`;
  els[`slotName${docId}`].textContent = loaded ? doc.name : `Abrir PDF ${docId}`;
  els[`slotMeta${docId}`].textContent = loaded
    ? `${doc.numPages} ${doc.numPages === 1 ? 'página' : 'páginas'} · ${formatBytes(doc.file?.size)}`
    : 'clique ou arraste';
  els[`paneName${docId}`].textContent = loaded ? doc.name : `Arquivo ${docId}`;
  els[`paneMeta${docId}`].textContent = loaded
    ? `${doc.numPages} ${doc.numPages === 1 ? 'página' : 'páginas'} · ${formatBytes(doc.file?.size)}`
    : 'Nenhum PDF carregado';
  els[`layerName${docId}`].textContent = loaded ? doc.name : `Arquivo ${docId}`;
  doc.emptyEl.classList.toggle('hidden', loaded);
  doc.loadingEl.classList.toggle('hidden', !doc.loading);
  els.overlayEmptyA.textContent = docs.A.name || 'base / revisão anterior';
  els.overlayEmptyB.textContent = docs.B.name || 'revisão nova';
}

function updateModeUI() {
  const side = state.mode === 'side';
  els.modeSideBtn.classList.toggle('is-active', side);
  els.modeOverlayBtn.classList.toggle('is-active', !side);
  els.modeSideBtn.setAttribute('aria-pressed', String(side));
  els.modeOverlayBtn.setAttribute('aria-pressed', String(!side));
  els.workspace.dataset.mode = state.mode;
  els.syncBtn.classList.toggle('hidden', !side);
  els.syncBtn.classList.toggle('is-active', state.sync);
  els.syncBtn.setAttribute('aria-pressed', String(state.sync));
  els.workspace.classList.toggle('is-synced', side && state.sync && bothLoaded());
  if (!side) {
    state.overlay.moveB = false;
  }
  updateMoveBUI();
  updateHint();
}

function updateHint() {
  if (state.mode === 'overlay') {
    els.modeHint.textContent = state.overlay.moveB
      ? 'Arraste a camada B · setas ajustam 1 px · Shift = 10 px.'
      : 'Opacidade independente · arraste B para alinhar.';
    return;
  }
  if (!anyLoaded()) {
    els.modeHint.textContent = 'Abra os dois PDFs para comparar.';
  } else if (!bothLoaded()) {
    els.modeHint.textContent = 'Carregue o outro PDF para comparar os dois.';
  } else if (state.sync && state.anchor) {
    els.modeHint.textContent = `Rolagem sincronizada pela âncora · A p. ${state.anchor.a.page + 1} ↔ B p. ${state.anchor.b.page + 1}.`;
  } else if (state.sync) {
    els.modeHint.textContent = 'Role qualquer lado: o outro acompanha na mesma proporção.';
  } else {
    els.modeHint.textContent = 'Rolagem independente nos dois arquivos.';
  }
}

function updatePageUI() {
  const total = pageTotal();
  if (state.page >= total) state.page = total - 1;
  if (state.page < 0) state.page = 0;
  els.pageInput.value = String(state.page + 1);
  els.pageInput.max = String(total);
  els.pageTotal.textContent = `/ ${total}`;
  els.prevPage.disabled = state.page <= 0;
  els.nextPage.disabled = state.page >= total - 1;
  updateLayerStates();
  updateOverlayPageInfo();
}

function updateLayerStates() {
  for (const docId of ['A', 'B']) {
    const doc = docs[docId];
    const el = els[`layerState${docId}`];
    if (!doc.pdf) {
      el.textContent = '—';
      continue;
    }
    const idx = overlayPageIndex(docId);
    el.textContent =
      idx >= 0 && idx < doc.numPages ? `p. ${idx + 1} de ${doc.numPages}` : 'página não existe';
  }
}

function updateOverlayPageInfo() {
  const a = docs.A.pdf ? overlayPageIndex('A') : -1;
  const b = docs.B.pdf ? overlayPageIndex('B') : -1;
  const label = (docId, idx) => {
    const doc = docs[docId];
    if (!doc.pdf) return `${docId} —`;
    if (idx < 0 || idx >= doc.numPages) return `${docId} —`;
    return `${docId} p. ${idx + 1}/${doc.numPages}`;
  };
  els.overlayPageInfo.textContent = `${label('A', a)} · ${label('B', b)}`;
}

function updateZoomUI() {
  els.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
  els.fitBtn.classList.toggle('ghost', !state.fitWidth);
  els.fitBtn.classList.toggle('is-active', state.fitWidth);
  els.fitBtn.setAttribute('aria-pressed', String(state.fitWidth));
}

function updateAnchorUI() {
  const has = Boolean(state.anchor);
  els.anchorChip.classList.toggle('hidden', !has);
  els.anchorNoteA.classList.toggle('hidden', !has);
  els.anchorNoteB.classList.toggle('hidden', !has);
  if (has) {
    els.anchorChipText.textContent = `Âncora A p. ${state.anchor.a.page + 1} ↔ B p. ${state.anchor.b.page + 1}`;
    els.anchorNoteA.textContent = `âncora p. ${state.anchor.a.page + 1}`;
    els.anchorNoteB.textContent = `âncora p. ${state.anchor.b.page + 1}`;
    els.calibrateBtn.classList.add('is-active');
  } else {
    els.anchorNoteA.textContent = '';
    els.anchorNoteB.textContent = '';
    els.calibrateBtn.classList.remove('is-active');
  }
  updateHint();
}

function updateTargetUI() {
  for (const docId of ['A', 'B']) {
    els[`focus${docId}`].classList.toggle('is-target', state.activeDoc === docId);
  }
  document.querySelectorAll('.seg-btn[data-target]').forEach((btn) => {
    const active = btn.dataset.target === state.activeDoc;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  if (state.mode === 'overlay') {
    els.annotateHint.innerHTML = `As novas áreas serão marcadas no <b>arquivo ${state.activeDoc}</b>.`;
  } else {
    els.annotateHint.innerHTML = 'Arraste sobre uma página; o arquivo é definido pelo painel em que você desenhar.';
  }
}

function updateOffsetReadout() {
  els.offsetReadout.textContent = `Δ ${formatMm(state.overlay.offsetX)} · ${formatMm(state.overlay.offsetY)} mm`;
}

function updateEyeButtons() {
  els.eyeA.setAttribute('aria-pressed', String(state.overlay.visibleA));
  els.eyeB.setAttribute('aria-pressed', String(state.overlay.visibleB));
  els.eyeA.querySelector('use').setAttribute('href', state.overlay.visibleA ? '#i-eye' : '#i-eye-off');
  els.eyeB.querySelector('use').setAttribute('href', state.overlay.visibleB ? '#i-eye' : '#i-eye-off');
}

function updateMoveBUI() {
  const active = state.mode === 'overlay' && state.overlay.moveB;
  els.moveBBtn.setAttribute('aria-pressed', String(active));
  els.moveBBtn.classList.toggle('is-active', active);
  els.overlayViewport.classList.toggle('move-b', active);
}

function formatScalePercent(scale) {
  return String(Number((scale * 100).toFixed(1)));
}

function updateGeometryUI() {
  for (const docId of ['A', 'B']) {
    const rotation = rotationFor(docId);
    document.querySelectorAll(`[data-rotate="${docId}"]`).forEach((btn) => {
      btn.classList.toggle('is-rotated', rotation !== 0);
      btn.title = `Girar arquivo ${docId} 90° (atual: ${rotation}°)`;
      btn.setAttribute('aria-label', `Girar arquivo ${docId} 90°, rotação atual ${rotation}°`);
      const deg = btn.querySelector(`[data-rotate-deg="${docId}"]`);
      if (deg) deg.textContent = `${rotation}°`;
    });
    document.querySelectorAll(`[data-scale="${docId}"]`).forEach((input) => {
      if (document.activeElement !== input) input.value = formatScalePercent(docs[docId].scale);
    });
  }
}

function updateCalibPages({ syncValues = false } = {}) {
  for (const docId of ['A', 'B']) {
    const doc = docs[docId];
    const input = els[`calibPage${docId}`];
    const total = els[`calibTotal${docId}`];
    const pages = doc.pdf ? doc.numPages : 0;
    input.disabled = !pages || !state.calibrating;
    input.max = pages ? String(pages) : '';
    total.textContent = pages ? `/ ${pages}` : '/ –';
    if (state.calibrating && syncValues && document.activeElement !== input) {
      input.value = String(visiblePageIndex(docId) + 1);
    }
  }
}

function applyOverlayControlsUI() {
  els.opacityA.value = String(Math.round(state.overlay.opacityA * 100));
  els.opacityB.value = String(Math.round(state.overlay.opacityB * 100));
  els.opacityAVal.textContent = `${Math.round(state.overlay.opacityA * 100)}%`;
  els.opacityBVal.textContent = `${Math.round(state.overlay.opacityB * 100)}%`;
  els.blendSelect.value = state.overlay.blend;
  updateEyeButtons();
  updateOffsetReadout();
}

function updateAllUI() {
  for (const docId of ['A', 'B']) updateDocUI(docId);
  updateModeUI();
  updatePageUI();
  updateZoomUI();
  updateAnchorUI();
  updateTargetUI();
  applyOverlayControlsUI();
  updateGeometryUI();
  updateCalibPages();
  updateOverlayEmpty();
  updateSidebarUI();
  applyOverlaySettings();
}

function updateOverlayEmpty() {
  els.overlayEmpty.classList.toggle('hidden', bothLoaded());
}

/* -------------------------------------------------------------------------- */
/*                              carregar PDFs                                 */
/* -------------------------------------------------------------------------- */

async function loadDoc(docId, file) {
  if (!file) return;
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  if (!isPdf) {
    toast('Escolha um arquivo PDF.');
    return;
  }

  const doc = docs[docId];
  const token = ++doc.loadToken;
  setDocLoading(docId, true);
  doc.scrollEl.scrollTop = 0;
  doc.scrollEl.scrollLeft = 0;

  try {
    const buffer = await file.arrayBuffer();
    const task = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      isEvalSupported: false,
    });
    const pdf = await task.promise;

    if (token !== doc.loadToken) {
      task.destroy().catch(() => {});
      return;
    }

    const pages = [];
    for (let i = 0; i < pdf.numPages; i += 1) {
      if (token !== doc.loadToken) {
        task.destroy().catch(() => {});
        return;
      }
      const page = await pdf.getPage(i + 1);
      const viewport = page.getViewport({ scale: 1 });
      pages.push({ width: viewport.width, height: viewport.height });
    }

    state.savePairSoon.flush();
    captureTool.cancel();
    const oldTask = doc.loadTask;
    doc.pdf = pdf;
    doc.loadTask = task;
    doc.file = file;
    doc.name = file.name || `PDF ${docId}`;
    doc.signature = signatureFor(file);
    doc.numPages = pdf.numPages;
    doc.pages = pages;
    doc.loadToken = token;
    if (oldTask) oldTask.destroy().catch(() => {});
    if (doc.observer) doc.observer.disconnect();
    doc.observer = null;

    resetOverlayDoc(docId);
    loadStoredAnnotations(docId);
    resetAlignmentState();
    state.page = 0;
    state.selectedId = null;
    setDocLoading(docId, false);
    updateDocUI(docId);
    buildSidePages(docId);
    updateAnnoList();
    updateAllUI();
    applyOverlayControlsUI();

    if (bothLoaded()) {
      if (restorePairSettings()) {
        applySideSizes('A');
        applySideSizes('B');
        updatePageUI();
      } else {
        docs.A.scale = 1;
        docs.B.scale = 1;
        applySideSizes('A');
        applySideSizes('B');
      }
    }

    state.fitWidth = true;
    if (state.mode === 'overlay') {
      state.page = clamp(state.page, 0, pageTotal() - 1);
      recalcFit();
      renderOverlay({ center: true });
    } else {
      recalcFit();
      if (bothLoaded()) scrollToPageBoth(state.page, { silent: true });
      else scrollToPage(docId, state.page);
      renderVisiblePages('A');
      renderVisiblePages('B');
      updatePageUI();
    }
    updateAnchorUI();
    updateAllUI();
    reports.refresh();
    toast(`${doc.name} carregado · ${doc.numPages} ${doc.numPages === 1 ? 'página' : 'páginas'}.`);
  } catch (error) {
    console.error(error);
    toast('Não foi possível abrir este PDF. Verifique se ele está protegido por senha ou corrompido.', 4200);
  } finally {
    if (token === doc.loadToken) {
      setDocLoading(docId, false);
      updateDocUI(docId);
      updateOverlayEmpty();
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                              páginas · lado a lado                         */
/* -------------------------------------------------------------------------- */

function buildSidePages(docId) {
  const doc = docs[docId];
  if (doc.observer) doc.observer.disconnect();
  doc.pagesEl.innerHTML = '';
  doc.pageEls = [];

  for (let i = 0; i < doc.numPages; i += 1) {
    const size = displayPageSize(docId, i);
    const wrap = makeElement('div', 'page');
    wrap.dataset.doc = docId;
    wrap.dataset.page = String(i);
    wrap.style.width = `${size.width * state.zoom * (doc.scale || 1)}px`;
    wrap.style.height = `${size.height * state.zoom * (doc.scale || 1)}px`;

    const canvas = document.createElement('canvas');
    canvas.className = 'page-canvas';
    canvas.setAttribute('aria-label', `Arquivo ${docId}, página ${i + 1}`);

    const annoLayer = makeElement('div', 'anno-layer');
    annoLayer.dataset.doc = docId;
    annoLayer.dataset.page = String(i);

    const markerLayer = makeElement('div', 'marker-layer');
    const label = makeElement('span', 'page-label', `${docId} · página ${i + 1}`);
    wrap.append(canvas, annoLayer, markerLayer, label);
    doc.pagesEl.append(wrap);

    doc.pageEls.push({
      index: i,
      wrap,
      canvas,
      annoLayer,
      markerLayer,
      width: size.width,
      height: size.height,
      rotation: rotationFor(docId),
      renderedScale: 0,
      renderScale: 0,
      renderTask: null,
      renderToken: 0,
    });
  }

  doc.observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const pageEl = doc.pageEls[Number(entry.target.dataset.page)];
        if (pageEl) ensurePageRendered(docId, pageEl);
      }
    },
    { root: doc.scrollEl, rootMargin: '700px 0px', threshold: 0.01 },
  );

  doc.pageEls.forEach((pageEl) => doc.observer.observe(pageEl.wrap));
  applySideSizes(docId);
  refreshMarkers();
  renderSideAnnotations(docId);
}

function applySideSizes(docId) {
  const doc = docs[docId];
  for (const pageEl of doc.pageEls) {
    const size = displayPageSize(docId, pageEl.index);
    pageEl.width = size.width;
    pageEl.height = size.height;
    pageEl.wrap.style.width = `${size.width * state.zoom * (doc.scale || 1)}px`;
    pageEl.wrap.style.height = `${size.height * state.zoom * (doc.scale || 1)}px`;
  }
  if (captureTool.active) captureTool.refresh();
}

function cancelSideRenders(docId) {
  const doc = docs[docId];
  for (const pageEl of doc.pageEls) {
    pageEl.renderToken += 1;
    if (pageEl.renderTask) {
      pageEl.renderTask.cancel();
      pageEl.renderTask = null;
    }
  }
}

async function ensurePageRendered(docId, pageEl) {
  const doc = docs[docId];
  if (!doc.pdf) return;
  const targetScale = pageRenderScale(docId, pageEl.index);
  const targetRotation = rotationFor(docId);
  const rotationChanged = pageEl.rotation !== targetRotation;

  if (pageEl.renderTask) {
    if (!rotationChanged && pageEl.renderScale === targetScale) return;
    pageEl.renderTask.cancel();
    pageEl.renderTask = null;
  }
  if (!rotationChanged && pageEl.renderedScale === targetScale && pageEl.canvas.width > 1) return;

  const token = ++pageEl.renderToken;
  try {
    const page = await doc.pdf.getPage(pageEl.index + 1);
    if (token !== pageEl.renderToken) return;

    const pageRotation = normalizeRotation(page.rotate + targetRotation);
    const viewport = page.getViewport({ scale: targetScale, rotation: pageRotation });

    pageEl.renderedScale = 0;
    pageEl.canvas.width = Math.max(1, Math.floor(viewport.width));
    pageEl.canvas.height = Math.max(1, Math.floor(viewport.height));
    pageEl.rotation = targetRotation;
    pageEl.renderScale = targetScale;
    const task = page.render({ canvas: pageEl.canvas, viewport });
    pageEl.renderTask = task;
    await task.promise;

    if (token === pageEl.renderToken) {
      pageEl.renderedScale = targetScale;
      refreshPins();
    }
  } catch (error) {
    if (error?.name !== 'RenderingCancelledException') {
      console.warn(`Falha ao renderizar ${docId} p. ${pageEl.index + 1}`, error);
    }
  } finally {
    if (pageEl.renderToken === token) pageEl.renderTask = null;
  }
}

function renderVisiblePages(docId) {
  const doc = docs[docId];
  if (!doc.pdf) return;
  const rootRect = doc.scrollEl.getBoundingClientRect();
  for (const pageEl of doc.pageEls) {
    const rect = pageEl.wrap.getBoundingClientRect();
    if (rect.bottom >= rootRect.top - 700 && rect.top <= rootRect.bottom + 700) {
      ensurePageRendered(docId, pageEl);
    }
  }
}

function resetOverlayDoc(docId) {
  const doc = docs[docId];
  const ov = doc.overlay;
  ov.renderToken += 1;
  if (ov.task) {
    ov.task.cancel();
    ov.task = null;
  }
  ov.pageIndex = -1;
  ov.rotation = null;
  ov.renderedScale = 0;
  ov.renderScale = 0;
  ov.canvas.width = 0;
  ov.canvas.height = 0;
  ov.layerEl.classList.add('hidden');
  ov.annoEl.classList.add('hidden');
}

/* -------------------------------------------------------------------------- */
/*                                   scroll                                   */
/* -------------------------------------------------------------------------- */

const scrollGuard = { A: 0, B: 0 };
let pageScrollFrame = null;

function getAnchorDelta() {
  if (!state.anchor) return null;
  const aEl = docs.A.pageEls[state.anchor.a.page];
  const bEl = docs.B.pageEls[state.anchor.b.page];
  if (!aEl || !bEl) return null;
  const aPoint = unrotatedToDisplayedPoint(state.anchor.a.x, state.anchor.a.y, rotationFor('A'));
  const bPoint = unrotatedToDisplayedPoint(state.anchor.b.x, state.anchor.b.y, rotationFor('B'));
  const aY = aEl.wrap.offsetTop + aPoint.y * aEl.wrap.offsetHeight;
  const bY = bEl.wrap.offsetTop + bPoint.y * bEl.wrap.offsetHeight;
  return bY - aY;
}

function syncFrom(docId, force = false) {
  if (state.mode !== 'side' || !state.sync || !bothLoaded()) return;
  const now = performance.now();
  if (!force && now < (scrollGuard[docId] || 0)) return;
  const fromDoc = docs[docId];
  const toId = docId === 'A' ? 'B' : 'A';
  const toDoc = docs[toId];
  if (!fromDoc.pdf || !toDoc.pdf) return;

  let target;
  if (state.anchor) {
    const fromIndex = visiblePageIndex(docId);
    const toIndex = fromIndex + (docId === 'A' ? state.pageDelta : -state.pageDelta);
    if (toIndex < 0 || toIndex >= toDoc.numPages) return;
    const fromPage = fromDoc.pageEls[fromIndex]?.wrap;
    const toPage = toDoc.pageEls[toIndex]?.wrap;
    if (!fromPage || !toPage || !fromPage.offsetHeight) return;
    const fromAnchor = state.anchor[docId.toLowerCase()];
    const toAnchor = state.anchor[toId.toLowerCase()];
    const fromPoint = unrotatedToDisplayedPoint(fromAnchor.x, fromAnchor.y, rotationFor(docId));
    const toPoint = unrotatedToDisplayedPoint(toAnchor.x, toAnchor.y, rotationFor(toId));
    const probe = Math.min(fromDoc.scrollEl.clientHeight * 0.22, 180);
    const toProbe = Math.min(toDoc.scrollEl.clientHeight * 0.22, 180);
    const fraction = (fromDoc.scrollEl.scrollTop + probe - fromPage.offsetTop) / fromPage.offsetHeight;
    target = toPage.offsetTop + (fraction - fromPoint.y + toPoint.y) * toPage.offsetHeight - toProbe;
  } else {
    const fromRange = fromDoc.scrollEl.scrollHeight - fromDoc.scrollEl.clientHeight;
    const toRange = toDoc.scrollEl.scrollHeight - toDoc.scrollEl.clientHeight;
    if (fromRange <= 0 || toRange <= 0) return;
    target = (fromDoc.scrollEl.scrollTop / fromRange) * toRange;
  }

  const max = Math.max(0, toDoc.scrollEl.scrollHeight - toDoc.scrollEl.clientHeight);
  target = clamp(target, 0, max);
  if (Math.abs(toDoc.scrollEl.scrollTop - target) < 1) return;
  scrollGuard[toId] = performance.now() + 90;
  toDoc.scrollEl.scrollTop = target;
}

function onPaneScroll(docId) {
  if (state.mode !== 'side') return;
  if (performance.now() < (scrollGuard[docId] || 0)) return;
  if (pageScrollFrame) cancelAnimationFrame(pageScrollFrame);
  pageScrollFrame = requestAnimationFrame(() => {
    pageScrollFrame = null;
    updateCurrentPageFromScroll(docId);
  });
  syncFrom(docId);
}

function visiblePageIndex(docId) {
  const doc = docs[docId];
  if (!doc.pdf || !doc.pageEls.length) return 0;
  const probe = doc.scrollEl.scrollTop + Math.min(doc.scrollEl.clientHeight * 0.22, 180);
  let page = 0;
  for (const pageEl of doc.pageEls) {
    if (pageEl.wrap.offsetTop <= probe) page = pageEl.index;
    else break;
  }
  return page;
}

function updateCurrentPageFromScroll(docId) {
  const doc = docs[docId];
  if (!doc.pdf || !doc.pageEls.length) return;
  const page = visiblePageIndex(docId);

  let referencePage = page;
  if (docId === 'B' && docs.A.pdf) referencePage = page - state.pageDelta;
  if (docs.A.pdf) {
    referencePage = clamp(referencePage, 0, docs.A.numPages - 1);
  }
  if (referencePage !== state.page) {
    state.page = referencePage;
    updatePageUI();
    savePairDebounced();
  }
}

function scrollToPage(docId, pageIndex) {
  const doc = docs[docId];
  if (!doc.pdf) return;
  const pageEl = doc.pageEls[clamp(pageIndex, 0, doc.numPages - 1)];
  if (!pageEl) return;
  scrollGuard[docId] = performance.now() + 120;
  doc.scrollEl.scrollTop = Math.max(0, pageEl.wrap.offsetTop - 18);
}

function scrollToPageBoth(pageIndex, { silent = false, guard = true } = {}) {
  const n = clamp(pageIndex, 0, pageTotal() - 1);
  if (!silent && n !== state.page) {
    state.page = n;
    updatePageUI();
  }
  if (docs.A.pdf) scrollToPage('A', n);
  const bIndex = docs.B.pdf ? n + state.pageDelta : n;
  if (docs.B.pdf && bIndex >= 0 && bIndex < docs.B.numPages) scrollToPage('B', bIndex);
  if (guard) {
    scrollGuard.A = performance.now() + 140;
    scrollGuard.B = performance.now() + 140;
  }
  if (!silent) savePairDebounced();
}

function savePairDebounced() {
  state.savePairSoon();
}

/* -------------------------------------------------------------------------- */
/*                                zoom e ajuste                               */
/* -------------------------------------------------------------------------- */

function pageTotal() {
  const A = docs.A;
  const B = docs.B;
  if (!A.pdf && !B.pdf) return 1;
  if (!B.pdf) return Math.max(1, A.numPages);
  if (!A.pdf) return Math.max(1, B.numPages);
  return Math.max(1, A.numPages, B.numPages - state.pageDelta);
}

function computeFitScale(mode = state.mode) {
  let maxWidth = 0;
  for (const docId of ['A', 'B']) {
    const factor = docs[docId].scale || 1;
    for (const page of docs[docId].pages) {
      maxWidth = Math.max(maxWidth, rotatedPageSize(page, rotationFor(docId)).width * factor);
    }
  }
  if (!maxWidth) return 1;

  let available;
  if (mode === 'side') {
    const widths = ['A', 'B']
      .filter((docId) => docs[docId].pdf)
      .map((docId) => docs[docId].scrollEl.clientWidth)
      .filter((width) => width > 0);
    available = (widths.length ? Math.min(...widths) : window.innerWidth / 2) - 66;
  } else {
    available = els.overlayViewport.clientWidth - 120;
  }
  return available / maxWidth;
}

function maxLayoutZoom() {
  let longestPageSide = 1;
  let tallestStack = 1;
  for (const doc of [docs.A, docs.B]) {
    let stackHeight = 0;
    for (const page of doc.pages) {
      const longSide = Math.max(page.width, page.height) * doc.scale;
      longestPageSide = Math.max(longestPageSide, longSide);
      stackHeight += longSide;
    }
    tallestStack = Math.max(tallestStack, stackHeight);
  }
  const overlayExtent = longestPageSide + Math.max(
    Math.abs(state.overlay.offsetX),
    Math.abs(state.overlay.offsetY),
  );
  // Leave room for page gaps and padding within the browser's scroll range.
  return Math.max(0.1, MAX_SCROLL_EXTENT / Math.max(tallestStack, overlayExtent));
}

function recalcFit() {
  state.fitWidth = true;
  const target = computeFitScale(state.mode);
  setZoom(target, { fit: true });
}

function setZoom(nextZoom, { fit = false, preserve = true } = {}) {
  const target = clamp(nextZoom, 0.1, maxLayoutZoom());
  const previous = state.zoom;
  state.fitWidth = fit;
  updateZoomUI();
  if (Math.abs(target - previous) < 0.0005) {
    updateZoomUI();
    return;
  }

  const oldScroll = {
    A: docs.A.scrollEl.scrollTop,
    B: docs.B.scrollEl.scrollTop,
  };
  const overlayCenter = state.mode === 'overlay' ? getOverlayCenter() : null;
  state.zoom = target;

  if (state.mode === 'side') {
    cancelSideRenders('A');
    cancelSideRenders('B');
    applySideSizes('A');
    applySideSizes('B');
    if (preserve) {
      const ratio = target / previous;
      for (const docId of ['A', 'B']) {
        const doc = docs[docId];
        if (!doc.pdf || !doc.pageEls.length) continue;
        scrollGuard[docId] = performance.now() + 150;
        doc.scrollEl.scrollTop = oldScroll[docId] * ratio;
      }
    }
    renderVisiblePages('A');
    renderVisiblePages('B');
  } else {
    layoutOverlay();
    if (overlayCenter) restoreOverlayCenter(overlayCenter);
    renderOverlay({ center: false });
  }

  updateZoomUI();
}

function zoomBy(factor) {
  state.fitWidth = false;
  setZoom(state.zoom * factor, { fit: false });
}

function getOverlayCenter() {
  const vp = els.overlayViewport;
  const stage = els.overlayStage;
  return {
    x: (vp.scrollLeft + vp.clientWidth / 2) / Math.max(1, stage.offsetWidth),
    y: (vp.scrollTop + vp.clientHeight / 2) / Math.max(1, stage.offsetHeight),
  };
}

function restoreOverlayCenter(center) {
  const vp = els.overlayViewport;
  const stage = els.overlayStage;
  vp.scrollLeft = center.x * stage.offsetWidth - vp.clientWidth / 2;
  vp.scrollTop = center.y * stage.offsetHeight - vp.clientHeight / 2;
}

/* -------------------------------------------------------------------------- */
/*                               troca de modo                                */
/* -------------------------------------------------------------------------- */

function setMode(mode, { internal = false, force = false } = {}) {
  if (mode !== 'side' && mode !== 'overlay') return;
  if (state.calibrating && !internal) cancelCalibration({ silent: true });
  if (mode === state.mode && !force) {
    updateModeUI();
    return;
  }

  captureTool.cancel();
  state.mode = mode;
  els.sideView.classList.toggle('hidden', mode !== 'side');
  els.overlayView.classList.toggle('hidden', mode !== 'overlay');
  updateModeUI();
  updateTargetUI();
  updateAnchorUI();

  if (state.fitWidth) {
    recalcFit();
  } else {
    updateZoomUI();
  }

  if (mode === 'side') {
    applySideSizes('A');
    applySideSizes('B');
    if (anyLoaded()) {
      scrollToPageBoth(state.page, { silent: true });
      renderVisiblePages('A');
      renderVisiblePages('B');
    }
  } else {
    state.page = clamp(state.page, 0, pageTotal() - 1);
    renderOverlay({ center: true });
  }

  applyOverlaySettings();
  updatePageUI();
  saveUI();
}


/* -------------------------------------------------------------------------- */
/*                                  overlay                                   */
/* -------------------------------------------------------------------------- */

function overlayPageIndex(docId) {
  const doc = docs[docId];
  if (!doc.pdf) return -1;
  const index = docId === 'A' ? state.page : state.page + state.pageDelta;
  return index >= 0 && index < doc.numPages ? index : -1;
}

function applyOverlaySettings() {
  const a = state.overlay;
  els.overlayPageA.style.opacity = a.visibleA ? String(a.opacityA) : '0';
  els.overlayPageB.style.opacity = a.visibleB ? String(a.opacityB) : '0';
  const inks = INK_MODES.get(a.blend);
  els.overlayStage.classList.toggle('is-ink-comparison', Boolean(inks));
  els.canvasLayerB.style.mixBlendMode = inks ? 'multiply' : a.blend;
  els.canvasLayerA.style.mixBlendMode = 'normal';
  // Filtering the canvases (not their pixels) preserves the originals, including
  // the unfiltered canvas used by annotation previews. It also follows re-renders.
  els.overlayCanvasA.style.filter = inks ? `url("#parpdf-ink-${inks[0]}")` : '';
  els.overlayCanvasB.style.filter = inks ? `url("#parpdf-ink-${inks[1]}")` : '';
  els.canvasLayerA.querySelector('.layer-tag').style.opacity = a.visibleA ? '1' : '0.3';
  els.canvasLayerB.querySelector('.layer-tag').style.opacity = a.visibleB ? '1' : '0.3';
  updateEyeButtons();
}

function layoutOverlay() {
  const zoom = state.zoom;
  const aIndex = overlayPageIndex('A');
  const bIndex = overlayPageIndex('B');
  const aPage = docs.A.pdf && aIndex >= 0 ? docs.A.pages[aIndex] : null;
  const bPage = docs.B.pdf && bIndex >= 0 ? docs.B.pages[bIndex] : null;

  const ovA = docs.A.overlay;
  const ovB = docs.B.overlay;
  ovA.layerEl.classList.toggle('hidden', !aPage);
  ovA.annoEl.classList.toggle('hidden', !aPage);
  ovB.layerEl.classList.toggle('hidden', !bPage);
  ovB.annoEl.classList.toggle('hidden', !bPage);

  if (!aPage && !bPage) {
    els.overlayStage.style.width = '0px';
    els.overlayStage.style.height = '0px';
    updateLayerStates();
    updateOverlayPageInfo();
    if (captureTool.active) captureTool.refresh();
    return;
  }

  const aSize = aPage ? rotatedPageSize(aPage, rotationFor('A')) : null;
  const bSize = bPage ? rotatedPageSize(bPage, rotationFor('B')) : null;
  const scaleA = docs.A.scale || 1;
  const scaleB = docs.B.scale || 1;
  const aw = aSize ? aSize.width * zoom * scaleA : 0;
  const ah = aSize ? aSize.height * zoom * scaleA : 0;
  const bw = bSize ? bSize.width * zoom * scaleB : 0;
  const bh = bSize ? bSize.height * zoom * scaleB : 0;
  const dx = state.overlay.offsetX * zoom;
  const dy = state.overlay.offsetY * zoom;

  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;
  if (aPage) {
    maxX = Math.max(maxX, aw);
    maxY = Math.max(maxY, ah);
  }
  if (bPage) {
    minX = Math.min(minX, dx);
    minY = Math.min(minY, dy);
    maxX = Math.max(maxX, dx + bw);
    maxY = Math.max(maxY, dy + bh);
  }

  const contentW = maxX - minX;
  const contentH = maxY - minY;
  const vpW = els.overlayViewport.clientWidth;
  const vpH = els.overlayViewport.clientHeight;
  const padX = Math.max(84, (vpW - contentW) / 2);
  const padY = Math.max(76, (vpH - contentH) / 2);
  const stageW = contentW + padX * 2;
  const stageH = contentH + padY * 2;
  const ox = padX - minX;
  const oy = padY - minY;

  els.overlayStage.style.width = `${stageW}px`;
  els.overlayStage.style.height = `${stageH}px`;

  const place = (layerEl, annoEl, x, y, w, h) => {
    layerEl.style.left = `${x}px`;
    layerEl.style.top = `${y}px`;
    layerEl.style.width = `${w}px`;
    layerEl.style.height = `${h}px`;
    annoEl.style.left = `${x}px`;
    annoEl.style.top = `${y}px`;
    annoEl.style.width = `${w}px`;
    annoEl.style.height = `${h}px`;
  };

  if (aPage) {
    place(ovA.layerEl, ovA.annoEl, ox, oy, aw, ah);
    ovA.pageEl.style.width = `${aw}px`;
    ovA.pageEl.style.height = `${ah}px`;
  }
  if (bPage) {
    place(ovB.layerEl, ovB.annoEl, ox + dx, oy + dy, bw, bh);
    ovB.pageEl.style.width = `${bw}px`;
    ovB.pageEl.style.height = `${bh}px`;
  }

  applyOverlaySettings();
  updateLayerStates();
  updateOverlayPageInfo();
  updateOverlayEmpty();
  if (captureTool.active) captureTool.refresh();
}

function renderOverlay({ center = false } = {}) {
  updateOverlayEmpty();
  layoutOverlay();
  renderOverlayPage('A');
  renderOverlayPage('B');
  renderOverlayAnnotations();
  updateOverlayPageInfo();
  if (center) requestAnimationFrame(() => centerOverlay());
}

async function renderOverlayPage(docId) {
  const doc = docs[docId];
  const ov = doc.overlay;
  const index = overlayPageIndex(docId);

  if (!doc.pdf || index < 0) {
    if (ov.pageIndex !== -1) resetOverlayDoc(docId);
    return;
  }

  const targetScale = pageRenderScale(docId, index);
  const targetRotation = rotationFor(docId);
  if (
    ov.pageIndex === index &&
    ov.rotation === targetRotation &&
    ov.renderScale === targetScale
  ) {
    if (ov.renderedScale === targetScale) refreshPins();
    return;
  }

  ov.renderToken += 1;
  const token = ov.renderToken;
  if (ov.task) {
    ov.task.cancel();
    ov.task = null;
  }
  ov.pageIndex = index;
  ov.rotation = targetRotation;
  ov.renderScale = targetScale;
  ov.renderedScale = 0;

  try {
    const page = await doc.pdf.getPage(index + 1);
    if (token !== ov.renderToken) return;

    const pageRotation = normalizeRotation(page.rotate + targetRotation);
    const viewport = page.getViewport({ scale: targetScale, rotation: pageRotation });

    ov.canvas.width = Math.max(1, Math.floor(viewport.width));
    ov.canvas.height = Math.max(1, Math.floor(viewport.height));
    const task = page.render({ canvas: ov.canvas, viewport });
    ov.task = task;
    await task.promise;

    if (token === ov.renderToken) {
      ov.renderedScale = targetScale;
      refreshPins();
    }
  } catch (error) {
    if (token === ov.renderToken) ov.renderScale = 0;
    if (error?.name !== 'RenderingCancelledException') {
      console.warn(`Falha ao renderizar overlay ${docId}`, error);
    }
  } finally {
    if (ov.renderToken === token) ov.task = null;
  }
}

function centerOverlay() {
  const vp = els.overlayViewport;
  const stage = els.overlayStage;
  vp.scrollLeft = Math.max(0, (stage.offsetWidth - vp.clientWidth) / 2);
  vp.scrollTop = Math.max(0, (stage.offsetHeight - vp.clientHeight) / 2);
}

/* -------------------------------------------------------------------------- */
/*                          anotações · renderização                          */
/* -------------------------------------------------------------------------- */

function getRenderedCanvas(docId, pageIndex) {
  const doc = docs[docId];
  if (!doc.pdf) return null;
  if (state.mode === 'overlay') {
    const ov = doc.overlay;
    return ov.pageIndex === pageIndex &&
      ov.rotation === rotationFor(docId) &&
      ov.renderedScale === pageRenderScale(docId, pageIndex) &&
      ov.canvas.width > 1
      ? ov.canvas
      : null;
  }
  const pageEl = doc.pageEls[pageIndex];
  return pageEl &&
    pageEl.rotation === rotationFor(docId) &&
    pageEl.renderedScale === pageRenderScale(docId, pageIndex) &&
    pageEl.canvas.width > 1
    ? pageEl.canvas
    : null;
}

function drawPinPlate(box, ann) {
  const plate = box.querySelector('.pin-plate');
  if (!plate || state.mode !== 'overlay' || !ann.pinned) return;
  const source = getRenderedCanvas(ann.doc, ann.page);
  if (!source || !source.width || !source.clientWidth) return;

  const width = box.offsetWidth;
  const height = box.offsetHeight;
  if (width < 2 || height < 2) return;

  const scaleX = source.width / source.clientWidth;
  const scaleY = source.height / source.clientHeight;
  // A pinned crop cannot gain detail from a larger bitmap than its source.
  plate.width = Math.min(source.width, Math.max(1, Math.round(width * scaleX)));
  plate.height = Math.min(source.height, Math.max(1, Math.round(height * scaleY)));
  const ctx = plate.getContext('2d');
  if (!ctx) return;

  const rect = annotationDisplayRect(ann);
  const sx = rect.x * source.clientWidth;
  const sy = rect.y * source.clientHeight;
  const sw = rect.w * source.clientWidth;
  const sh = rect.h * source.clientHeight;
  ctx.clearRect(0, 0, plate.width, plate.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    source,
    sx * scaleX,
    sy * scaleY,
    sw * scaleX,
    sh * scaleY,
    0,
    0,
    plate.width,
    plate.height,
  );
}

function refreshPins() {
  if (state.mode !== 'overlay') return;
  document.querySelectorAll('.anno-box.is-pinned').forEach((box) => {
    const ann = findAnnotation(box.dataset.id);
    if (ann) drawPinPlate(box, ann);
  });
}

function makeAnnotationBox(ann) {
  const box = makeElement('div', `anno-box${ann.pinned ? ' is-pinned' : ''}${ann.id === state.selectedId ? ' is-selected' : ''}`);
  box.dataset.id = ann.id;
  box.dataset.doc = ann.doc;
  box.style.setProperty('--c', ann.color);
  const rect = annotationDisplayRect(ann);
  box.style.left = `${rect.x * 100}%`;
  box.style.top = `${rect.y * 100}%`;
  box.style.width = `${rect.w * 100}%`;
  box.style.height = `${rect.h * 100}%`;
  box.title = ann.note || `${annotationLabel(ann)} · página ${ann.page + 1}`;

  const plate = document.createElement('canvas');
  plate.className = 'pin-plate';
  plate.setAttribute('aria-hidden', 'true');
  box.append(plate);

  const tag = makeElement('span', 'anno-tag', annotationLabel(ann));
  if (ann.pinned) tag.append(svgIcon('pin', 'pin-mini'));
  box.append(tag);
  return box;
}

function renderAnnotationsInto(layer, docId, pageIndex, showAnchor = false) {
  layer.replaceChildren();
  for (const ann of state.annotations[docId]) {
    if (ann.page !== pageIndex) continue;
    layer.append(makeAnnotationBox(ann));
  }
  const anchor = state.anchor?.[docId.toLowerCase()];
  if (showAnchor && anchor && anchor.page === pageIndex) {
    const marker = makeElement('div', 'anchor-marker');
    const point = unrotatedToDisplayedPoint(anchor.x, anchor.y, rotationFor(docId));
    marker.style.left = `${point.x * 100}%`;
    marker.style.top = `${point.y * 100}%`;
    marker.title = `Ponto de âncora do arquivo ${docId}`;
    const letter = makeElement('span', 'marker-letter', docId);
    marker.append(letter);
    layer.append(marker);
  }
  if (state.mode === 'overlay') {
    layer.querySelectorAll('.anno-box.is-pinned').forEach((box) => {
      const ann = findAnnotation(box.dataset.id);
      if (ann) requestAnimationFrame(() => drawPinPlate(box, ann));
    });
  }
}

function renderSideAnnotations(docId) {
  for (const pageEl of docs[docId].pageEls) {
    renderAnnotationsInto(pageEl.annoLayer, docId, pageEl.index);
  }
}

function renderOverlayAnnotations() {
  const aIndex = overlayPageIndex('A');
  const bIndex = overlayPageIndex('B');
  if (aIndex >= 0) renderAnnotationsInto(els.overlayAnnoA, 'A', aIndex, true);
  else els.overlayAnnoA.replaceChildren();
  if (bIndex >= 0) renderAnnotationsInto(els.overlayAnnoB, 'B', bIndex, true);
  else els.overlayAnnoB.replaceChildren();
}

function refreshAllAnnotationLayers() {
  for (const docId of ['A', 'B']) renderSideAnnotations(docId);
  renderOverlayAnnotations();
  refreshMarkers();
  refreshPins();
}

function makeMarker(docId, point, calibration = false) {
  const marker = makeElement('div', calibration ? 'calib-marker' : 'anchor-marker');
  const display = unrotatedToDisplayedPoint(point.x, point.y, rotationFor(docId));
  marker.style.left = `${display.x * 100}%`;
  marker.style.top = `${display.y * 100}%`;
  marker.append(makeElement('span', 'marker-letter', docId));
  return marker;
}

function refreshMarkers() {
  for (const docId of ['A', 'B']) {
    const doc = docs[docId];
    const anchor = state.anchor?.[docId.toLowerCase()];
    for (const pageEl of doc.pageEls) {
      pageEl.markerLayer.replaceChildren();
      if (anchor && anchor.page === pageEl.index) {
        pageEl.markerLayer.append(makeMarker(docId, anchor));
      }
      if (
        calibrationPoint &&
        calibrationPoint.doc === docId &&
        calibrationPoint.page === pageEl.index
      ) {
        pageEl.markerLayer.append(makeMarker(docId, calibrationPoint, true));
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                                anotações · UI                              */
/* -------------------------------------------------------------------------- */

let calibrationPoint = null;

function updateAnnoCount() {
  const total = state.annotations.A.length + state.annotations.B.length;
  els.annoCount.textContent = String(total);
  document.title = total ? `ParPDF — ${total} anotação${total > 1 ? 'ões' : ''}` : 'ParPDF — Comparador de revisões';
}

function updateAnnoList() {
  const total = state.annotations.A.length + state.annotations.B.length;
  updateAnnoCount();
  if (!total) {
    els.annoList.innerHTML = emptyAnnoHTML;
    return;
  }

  els.annoList.innerHTML = '';
  for (const docId of ['A', 'B']) {
    const list = state.annotations[docId].slice().sort((a, b) => a.page - b.page || a.seq - b.seq);
    if (!list.length) continue;

    const group = makeElement('div', 'anno-group');
    const head = makeElement('div', 'anno-group-head');
    const badge = makeElement('span', `doc-badge`, docId);
    head.append(badge, makeElement('span', '', `Arquivo ${docId} · ${list.length}`));
    group.append(head);

    for (const ann of list) {
      const item = makeElement('div', `anno-item${ann.id === state.selectedId ? ' is-selected' : ''}`);
      item.dataset.id = ann.id;
      item.style.setProperty('--c', ann.color);

      const itemHead = makeElement('div', 'anno-item-head');
      const swatch = makeElement('span', 'anno-swatch');
      const id = makeElement('span', 'anno-id', annotationLabel(ann));
      const page = makeElement('span', 'anno-page', `p. ${ann.page + 1}`);
      const actions = makeElement('div', 'anno-head-actions');

      const pinBtn = makeElement('button', `icon-btn pin-btn${ann.pinned ? ' is-active' : ''}`);
      pinBtn.type = 'button';
      pinBtn.title = ann.pinned ? 'Desafixar da sobreposição' : 'Fixar este trecho sobre o outro arquivo';
      pinBtn.setAttribute('aria-pressed', String(ann.pinned));
      pinBtn.append(svgIcon('pin'));

      const delBtn = makeElement('button', 'icon-btn');
      delBtn.type = 'button';
      delBtn.title = 'Excluir anotação';
      delBtn.append(svgIcon('trash'));

      actions.append(pinBtn, delBtn);
      itemHead.append(swatch, id, page, actions);

      const textarea = document.createElement('textarea');
      textarea.value = ann.note;
      textarea.placeholder = 'Escreva a nota…';
      textarea.rows = 2;
      textarea.addEventListener('input', () => {
        ann.note = textarea.value;
        state.saveAnnotationsSoon();
        document.querySelectorAll('.anno-box').forEach((box) => {
          if (box.dataset.id === ann.id) {
            box.title = ann.note || `${annotationLabel(ann)} · página ${ann.page + 1}`;
          }
        });
      });
      textarea.addEventListener('pointerdown', (event) => event.stopPropagation());

      const foot = makeElement('div', 'anno-item-foot');
      if (ann.pinned) {
        const pinState = makeElement('span', 'pin-state');
        pinState.append(svgIcon('pin'), document.createTextNode('fixado na sobreposição'));
        foot.append(pinState);
      } else {
        foot.append(makeElement('span', '', 'clique no cabeçalho para ir'));
      }

      itemHead.addEventListener('click', () => selectAnnotation(ann.id));
      pinBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        toggleAnnotationPin(ann.id);
      });
      delBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        deleteAnnotation(ann.id);
      });

      item.append(itemHead, textarea, foot);
      group.append(item);
    }
    els.annoList.append(group);
  }
}

function updateSidebarUI() {
  const open = state.menusHidden ? state.focusAnnotationsOpen : state.sidebarOpen;
  els.workspace.classList.toggle('sidebar-closed', !open);
  els.sidebarToggle.classList.toggle('is-active', state.sidebarOpen);
  els.sidebarToggle.setAttribute('aria-pressed', String(state.sidebarOpen));
  els.focusAnnotationsBtn.setAttribute('aria-pressed', String(state.focusAnnotationsOpen));
  els.focusAnnotationsBtn.title = state.focusAnnotationsOpen ? 'Ocultar anotações' : 'Exibir só anotações';
}

function refreshMenuLayout(overlayCenter) {
  if (state.fitWidth) recalcFit();
  if (overlayCenter) {
    layoutOverlay();
    restoreOverlayCenter(overlayCenter);
  }
}

function setMenusHidden(hidden) {
  if (state.menusHidden === hidden) return;
  const overlayCenter = state.mode === 'overlay' ? getOverlayCenter() : null;
  state.menusHidden = hidden;
  state.focusAnnotationsOpen = false;
  if (!hidden) {
    state.sidebarOpen = true;
    saveUI();
  }
  els.app.classList.toggle('menus-hidden', hidden);
  els.floatingMenuActions.classList.toggle('hidden', !hidden);
  updateSidebarUI();
  refreshMenuLayout(overlayCenter);
  (hidden ? els.showMenusBtn : els.hideMenusBtn).focus({ preventScroll: true });
}

function setupSidebarOpen(open) {
  if (state.menusHidden) {
    if (state.focusAnnotationsOpen === open) return;
    const overlayCenter = state.mode === 'overlay' ? getOverlayCenter() : null;
    state.focusAnnotationsOpen = open;
    updateSidebarUI();
    refreshMenuLayout(overlayCenter);
    return;
  }
  state.sidebarOpen = open;
  updateSidebarUI();
  saveUI();
}

function setTool(tool) {
  if (state.calibrating && tool === 'area') {
    toast('Termine ou cancele a calibração antes de marcar áreas.');
    return;
  }
  state.tool = tool === 'area' ? 'area' : 'select';
  const area = state.tool === 'area';
  els.workspace.classList.toggle('tool-area', area);
  els.workspace.classList.toggle('tool-select', !area);
  els.annotateBtn.classList.toggle('is-active', area);
  els.annotateBtn.setAttribute('aria-pressed', String(area));
  if (area) {
    captureTool.cancel();
    state.overlay.moveB = false;
    updateMoveBUI();
    setupSidebarOpen(true);
  }
  updateTargetUI();
}

function selectAnnotation(id, { jump = true } = {}) {
  const ann = findAnnotation(id);
  if (!ann) return;
  state.selectedId = ann.id;
  state.activeDoc = ann.doc;
  updateTargetUI();
  setupSidebarOpen(true);
  if (jump) jumpToAnnotation(ann);
  refreshAllAnnotationLayers();
  updateAnnoList();
  requestAnimationFrame(() => {
    const item = els.annoList.querySelector(`.anno-item[data-id="${CSS.escape(ann.id)}"]`);
    item?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

function jumpToAnnotation(ann) {
  if (state.mode === 'overlay') {
    const reference = ann.doc === 'A' ? ann.page : ann.page - state.pageDelta;
    state.page = clamp(reference, 0, pageTotal() - 1);
    renderOverlay({ center: true });
    updatePageUI();
  } else {
    const reference = ann.doc === 'A' ? ann.page : ann.page - state.pageDelta;
    scrollToPageBoth(clamp(reference, 0, pageTotal() - 1), { silent: true });
    updatePageUI();
  }
  savePairDebounced();
  setTimeout(() => {
    document.querySelectorAll('.anno-box').forEach((box) => {
      if (box.dataset.id !== ann.id) return;
      box.classList.remove('flash');
      void box.offsetWidth;
      box.classList.add('flash');
    });
  }, 120);
}

function toggleAnnotationPin(id) {
  const ann = findAnnotation(id);
  if (!ann) return;
  ann.pinned = !ann.pinned;
  state.saveAnnotationsSoon();
  refreshAllAnnotationLayers();
  updateAnnoList();
  toast(
    ann.pinned
      ? 'Trecho fixado: ele fica sempre visível sobre a outra camada.'
      : 'Trecho desafixado da sobreposição.',
    2400,
  );
}

function deleteAnnotation(id) {
  const ann = findAnnotation(id);
  if (!ann) return;
  if (!window.confirm(`Excluir a anotação ${annotationLabel(ann)}?`)) return;
  state.annotations[ann.doc] = state.annotations[ann.doc].filter((item) => item.id !== id);
  if (state.selectedId === id) state.selectedId = null;
  state.saveAnnotationsSoon();
  refreshAllAnnotationLayers();
  updateAnnoList();
  toast('Anotação excluída.');
}

function setActiveColor(color) {
  if (!COLORS.has(color)) return;
  state.color = color;
  els.palette.querySelectorAll('.swatch').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.color === color);
  });
  const selected = state.selectedId ? findAnnotation(state.selectedId) : null;
  if (selected) {
    selected.color = color;
    state.saveAnnotationsSoon();
    refreshAllAnnotationLayers();
    updateAnnoList();
  }
  saveUI();
}

function createAnnotation({ docId, page, x, y, w, h }) {
  const doc = docs[docId];
  if (!doc.pdf || page < 0 || page >= doc.numPages) return;
  const stored = annotationStorageRect({ x, y, w, h }, rotationFor(docId));
  const seq = ++state.annotationSeq[docId];
  const ann = {
    id: randomId(),
    doc: docId,
    seq,
    page,
    x: clamp(stored.x, 0, Math.max(0, 1 - stored.w)),
    y: clamp(stored.y, 0, Math.max(0, 1 - stored.h)),
    w: stored.w,
    h: stored.h,
    color: state.color,
    note: '',
    pinned: false,
    createdAt: Date.now(),
  };
  state.annotations[docId].push(ann);
  state.selectedId = ann.id;
  state.activeDoc = docId;
  updateTargetUI();
  state.saveAnnotationsSoon();
  refreshAllAnnotationLayers();
  updateAnnoList();
  setupSidebarOpen(true);
  toast(`Área marcada no arquivo ${docId}, página ${page + 1}. Escreva a nota no painel.`, 2600);
  return ann;
}

function exportAnnotations() {
  if (!state.annotations.A.length && !state.annotations.B.length) {
    toast('Não há anotações para exportar.');
    return;
  }
  const payload = {
    version: 1,
    app: 'ParPDF',
    exportedAt: new Date().toISOString(),
    docs: {
      A: { name: docs.A.name, signature: docs.A.signature },
      B: { name: docs.B.name, signature: docs.B.signature },
    },
    annotations: state.annotations,
    anchor: state.anchor,
    pageDelta: state.pageDelta,
    offset: { x: state.overlay.offsetX, y: state.overlay.offsetY },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `parpdf-anotacoes-${stamp}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast('Anotações exportadas.');
}

async function importAnnotations(file) {
  if (!file) return;
  try {
    const payload = JSON.parse(await file.text());
    if (!payload || typeof payload !== 'object' || !payload.annotations) {
      throw new Error('Formato inválido');
    }
    if (!window.confirm('Importar este arquivo substituirá as anotações atuais dos dois PDFs. Continuar?')) {
      return;
    }
    let imported = 0;
    for (const docId of ['A', 'B']) {
      const doc = docs[docId];
      const rawList = Array.isArray(payload.annotations[docId]) ? payload.annotations[docId] : [];
      const normalized = rawList
        .map((raw) => normalizeStoredAnnotation(raw, docId, doc.numPages || 1))
        .filter(Boolean);
      state.annotations[docId] = normalized;
      state.annotationSeq[docId] = normalized.reduce((max, ann) => Math.max(max, ann.seq), 0);
      imported += normalized.length;
    }
    state.selectedId = null;
    state.saveAnnotationsSoon();
    refreshAllAnnotationLayers();
    updateAnnoList();
    toast(`${imported} anotação${imported === 1 ? '' : 'ões'} importada${imported === 1 ? '' : 's'}.`);
  } catch (error) {
    console.error(error);
    toast('Não foi possível importar: o JSON não está no formato esperado.', 4200);
  } finally {
    els.importInput.value = '';
  }
}


/* -------------------------------------------------------------------------- */
/*                                 calibração                                 */
/* -------------------------------------------------------------------------- */

function updateSyncUI() {
  els.syncBtn.classList.toggle('is-active', state.sync);
  els.syncBtn.setAttribute('aria-pressed', String(state.sync));
  els.workspace.classList.toggle('is-synced', state.mode === 'side' && state.sync && bothLoaded());
  updateHint();
}

function showCalibrationUI() {
  const cal = state.calibrating;
  if (!cal) {
    els.calibBar.classList.add('hidden');
    els.workspace.classList.remove('calibrating');
    return;
  }
  els.calibBar.classList.remove('hidden');
  els.workspace.classList.add('calibrating');
  if (cal.step === 'A') {
    els.calibTitle.textContent = 'Calibrar âncora · ponto no arquivo A';
    els.calibText.textContent = 'Clique no ponto de referência no arquivo A.';
    els.calibHint.textContent = 'Use A p. / B p. para abrir a folha certa em cada arquivo — elas podem ser diferentes.';
  } else {
    els.calibTitle.textContent = 'Calibrar âncora · ponto no arquivo B';
    els.calibText.textContent = 'Agora clique no mesmo ponto de referência no arquivo B.';
    els.calibHint.textContent = 'O ponto marcado no arquivo A está em amarelo. Use o mesmo detalhe no B.';
  }
  updateCalibPages();
}

function startCalibration() {
  if (!bothLoaded()) {
    toast('Carregue os dois PDFs para definir a âncora.');
    return;
  }
  if (state.calibrating) {
    cancelCalibration();
    return;
  }
  captureTool.cancel();
  setMenusHidden(false);
  setTool('select');
  state.overlay.moveB = false;
  state.draggingB = null;
  state.panning = null;
  calibrationPoint = null;
  state.calibrating = {
    step: 'A',
    a: null,
    b: null,
    returnMode: state.mode,
    syncWas: state.sync,
  };
  state.sync = false;
  updateSyncUI();
  if (state.mode === 'overlay') {
    setMode('side', { internal: true });
  }
  showCalibrationUI();
  updateCalibPages({ syncValues: true });
  refreshAllAnnotationLayers();
  refreshMarkers();
  toast('Clique no ponto de referência no arquivo A.', 2600);
}

function cancelCalibration({ silent = false } = {}) {
  const cal = state.calibrating;
  if (!cal) return;
  state.calibrating = null;
  calibrationPoint = null;
  state.sync = cal.syncWas;
  updateSyncUI();
  els.calibBar.classList.add('hidden');
  els.workspace.classList.remove('calibrating');
  refreshAllAnnotationLayers();
  refreshMarkers();
  if (cal.returnMode === 'overlay' && state.mode === 'side') {
    setMode('overlay', { internal: true });
  }
  if (!silent) toast('Calibração cancelada.');
}

function handleCalibrationPoint(event, pageEl) {
  const cal = state.calibrating;
  if (!cal) return;
  const docId = pageEl.dataset.doc;
  const pageIndex = Number(pageEl.dataset.page);
  if (cal.step === 'A' && docId !== 'A') {
    toast('Clique no arquivo A para marcar o primeiro ponto.');
    return;
  }
  if (cal.step === 'B' && docId !== 'B') {
    toast('Clique no arquivo B para marcar o ponto correspondente.');
    return;
  }

  const rect = pageEl.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
  const y = clamp((event.clientY - rect.top) / rect.height, 0, 1);
  const stored = displayedToUnrotatedPoint(x, y, rotationFor(docId));
  const point = { page: pageIndex, x: stored.x, y: stored.y };

  if (cal.step === 'A') {
    cal.a = point;
    cal.step = 'B';
    calibrationPoint = { doc: 'A', ...point };
    showCalibrationUI();
    refreshAllAnnotationLayers();
    refreshMarkers();
    toast('Ponto A marcado. Agora clique no mesmo detalhe no arquivo B.', 3000);
  } else {
    cal.b = point;
    applyCalibration(cal.a, point);
  }
}

function setOffsetFromAnchor() {
  const anchor = state.anchor;
  if (!anchor) return false;
  const aPage = docs.A.pages[anchor.a.page];
  const bPage = docs.B.pages[anchor.b.page];
  if (!aPage || !bPage) return false;
  const rotA = rotationFor('A');
  const rotB = rotationFor('B');
  const aSize = rotatedPageSize(aPage, rotA);
  const bSize = rotatedPageSize(bPage, rotB);
  const aPoint = unrotatedToDisplayedPoint(anchor.a.x, anchor.a.y, rotA);
  const bPoint = unrotatedToDisplayedPoint(anchor.b.x, anchor.b.y, rotB);
  state.overlay.offsetX = aPoint.x * aSize.width * docs.A.scale - bPoint.x * bSize.width * docs.B.scale;
  state.overlay.offsetY = aPoint.y * aSize.height * docs.A.scale - bPoint.y * bSize.height * docs.B.scale;
  return true;
}

// Keep A fixed and move B's reference point to match the current translation.
// The reference may lie outside B when the layers no longer overlap.
function updateAnchorFromOffset() {
  const anchor = state.anchor;
  if (!anchor) return false;
  const aPage = docs.A.pages[anchor.a.page];
  const bPage = docs.B.pages[anchor.b.page];
  if (!aPage || !bPage) return false;
  const aSize = rotatedPageSize(aPage, rotationFor('A'));
  const bSize = rotatedPageSize(bPage, rotationFor('B'));
  const aPoint = unrotatedToDisplayedPoint(anchor.a.x, anchor.a.y, rotationFor('A'));
  const bx = (aPoint.x * aSize.width * docs.A.scale - state.overlay.offsetX) / (bSize.width * docs.B.scale);
  const by = (aPoint.y * aSize.height * docs.A.scale - state.overlay.offsetY) / (bSize.height * docs.B.scale);
  const point = displayedToUnrotatedPoint(bx, by, rotationFor('B'));
  anchor.b.x = point.x;
  anchor.b.y = point.y;
  return true;
}

function applyCalibration(a, b) {
  const cal = state.calibrating;
  const returnMode = cal?.returnMode || state.mode;
  const syncWas = cal?.syncWas ?? state.sync;

  state.anchor = {
    a: { page: a.page, x: a.x, y: a.y },
    b: { page: b.page, x: b.x, y: b.y },
  };
  state.pageDelta = b.page - a.page;
  setOffsetFromAnchor();
  state.page = clamp(a.page, 0, pageTotal() - 1);
  state.calibrating = null;
  calibrationPoint = null;
  state.sync = syncWas;
  updateSyncUI();
  els.calibBar.classList.add('hidden');
  els.workspace.classList.remove('calibrating');
  state.overlay.moveB = false;

  if (returnMode === 'overlay') {
    setMode('overlay', { internal: true, force: true });
    renderOverlay({ center: true });
  } else {
    setMode('side', { internal: true, force: true });
    scrollAnchorIntoView(0.28);
  }

  refreshAllAnnotationLayers();
  refreshMarkers();
  updateAnchorUI();
  updatePageUI();
  updateOffsetReadout();
  savePairDebounced();
  toast(
    `Âncora aplicada: A p. ${a.page + 1} ↔ B p. ${b.page + 1}. A rolagem agora acompanha este ponto.`,
    4200,
  );
}

function scrollAnchorIntoView(ratio = 0.28) {
  if (!state.anchor) return;
  const aEl = docs.A.pageEls[state.anchor.a.page];
  const bEl = docs.B.pageEls[state.anchor.b.page];
  const aPoint = unrotatedToDisplayedPoint(state.anchor.a.x, state.anchor.a.y, rotationFor('A'));
  const bPoint = unrotatedToDisplayedPoint(state.anchor.b.x, state.anchor.b.y, rotationFor('B'));
  if (aEl) {
    scrollGuard.A = performance.now() + 160;
    docs.A.scrollEl.scrollTop = Math.max(
      0,
      aEl.wrap.offsetTop + aPoint.y * aEl.wrap.offsetHeight - docs.A.scrollEl.clientHeight * ratio,
    );
  }
  if (bEl) {
    scrollGuard.B = performance.now() + 160;
    docs.B.scrollEl.scrollTop = Math.max(
      0,
      bEl.wrap.offsetTop + bPoint.y * bEl.wrap.offsetHeight - docs.B.scrollEl.clientHeight * ratio,
    );
  }
}

function clearAnchor() {
  if (!state.anchor) return;
  state.anchor = null;
  state.pageDelta = 0;
  state.overlay.offsetX = 0;
  state.overlay.offsetY = 0;
  calibrationPoint = null;
  refreshAllAnnotationLayers();
  refreshMarkers();
  updateAnchorUI();
  updatePageUI();
  updateOffsetReadout();
  if (state.mode === 'overlay') {
    renderOverlay({ center: true });
  } else {
    scrollToPageBoth(state.page, { silent: true });
  }
  savePairDebounced();
  saveAnnotationsNow();
  toast('Âncora removida. Os arquivos voltaram ao alinhamento padrão.');
}

function alignToAnchor() {
  if (!setOffsetFromAnchor()) {
    state.overlay.offsetX = 0;
    state.overlay.offsetY = 0;
  }
  layoutOverlay();
  updateOffsetReadout();
  refreshAllAnnotationLayers();
  savePairDebounced();
  toast(state.anchor ? 'Camada B realinhada pela âncora.' : 'Deslocamento zerado.');
}

function refreshAfterGeometry({ center = false } = {}) {
  if (state.anchor) setOffsetFromAnchor();
  if (state.mode === 'side') {
    cancelSideRenders('A');
    cancelSideRenders('B');
    applySideSizes('A');
    applySideSizes('B');
    renderVisiblePages('A');
    renderVisiblePages('B');
  } else {
    layoutOverlay();
    renderOverlay({ center });
  }
  refreshAllAnnotationLayers();
  updateGeometryUI();
  updateOffsetReadout();
}

function rotateDoc(docId) {
  const doc = docs[docId];
  if (!doc.pdf) {
    toast(`Carregue o arquivo ${docId} para girar.`);
    return;
  }
  doc.rotation = normalizeRotation(doc.rotation + 90);
  refreshAfterGeometry();
  saveUI();
  savePairDebounced();
  toast(`Arquivo ${docId} girado para ${doc.rotation}°.`, 2200);
}

function setDocScale(docId, percent) {
  const doc = docs[docId];
  if (!doc.pdf) return;
  const scale = clamp(finite(percent, 100) / 100, 0.1, 4);
  if (Math.abs(scale - doc.scale) < 0.0005) {
    updateGeometryUI();
    return;
  }
  doc.scale = scale;
  if (state.anchor) setOffsetFromAnchor();
  if (state.mode === 'overlay') {
    layoutOverlay();
    renderOverlay();
  } else {
    cancelSideRenders(docId);
    applySideSizes(docId);
    renderVisiblePages(docId);
  }
  refreshPins();
  updateGeometryUI();
  updateOffsetReadout();
  savePairDebounced();
}

function matchPageWidth() {
  if (!bothLoaded()) {
    toast('Carregue os dois PDFs para igualar as larguras.');
    return;
  }
  const aIndex = state.anchor ? state.anchor.a.page : overlayPageIndex('A');
  const bIndex = state.anchor ? state.anchor.b.page : overlayPageIndex('B');
  if (aIndex < 0 || bIndex < 0) {
    toast('Não há páginas visíveis para igualar.');
    return;
  }
  const aSize = displayPageSize('A', aIndex);
  const bSize = displayPageSize('B', bIndex);
  if (!bSize.width) return;
  const target = clamp((aSize.width * docs.A.scale) / bSize.width, 0.1, 4);
  setDocScale('B', target * 100);
  toast(`Escala de B ajustada para ${formatScalePercent(target)}% — largura igual à de A.`, 3400);
}

function resetGeometry() {
  for (const docId of ['A', 'B']) {
    docs[docId].rotation = 0;
    docs[docId].scale = 1;
  }
  refreshAfterGeometry();
  saveUI();
  savePairDebounced();
  toast('Escala e rotação redefinidas para os dois arquivos.');
}

function resetAlignmentState() {
  state.anchor = null;
  state.pageDelta = 0;
  state.overlay.offsetX = 0;
  state.overlay.offsetY = 0;
  state.calibrating = null;
  calibrationPoint = null;
  if (els.calibBar) els.calibBar.classList.add('hidden');
  els.workspace?.classList.remove('calibrating');
}

/* -------------------------------------------------------------------------- */
/*                           capturas para relatório                          */
/* -------------------------------------------------------------------------- */

function activateCapture() {
  if (!bothLoaded()) {
    toast('Carregue os PDFs A e B para registrar uma captura.');
    return false;
  }
  if (state.calibrating) {
    toast('Termine ou cancele a calibração antes de capturar uma área.');
    return false;
  }
  if (state.mode === 'overlay' && ['A', 'B'].some((docId) => overlayPageIndex(docId) < 0)) {
    toast('Selecione um par de páginas dos PDFs A e B para registrar a captura.');
    return false;
  }
  setTool('select');
  state.overlay.moveB = false;
  updateMoveBUI();
  return true;
}

function getCaptureSurface(target) {
  const mode = state.mode;
  const sidePage = mode === 'side' ? target.closest('.page') : null;
  if (!sidePage && (mode === 'side' || !els.overlayViewport.contains(target) || target.closest('.overlay-empty'))) {
    return null;
  }
  const element = sidePage || els.overlayStage;
  const reference = sidePage?.dataset.doc;
  const referencePage = Number(sidePage?.dataset.page);
  const pages = sidePage
    ? [
      reference === 'A' ? referencePage : referencePage - state.pageDelta,
      reference === 'B' ? referencePage : referencePage + state.pageDelta,
    ]
    : ['A', 'B'].map(overlayPageIndex);
  const files = [docs.A.pdf, docs.B.pdf];
  if (pages.some((page, i) => page < 0 || page >= files[i].numPages)) {
    toast('A página selecionada não tem uma página correspondente no outro PDF.');
    return null;
  }

  function pageRects() {
    if (state.mode !== mode || docs.A.pdf !== files[0] || docs.B.pdf !== files[1]) return null;
    if (!sidePage) {
      if (overlayPageIndex('A') !== pages[0] || overlayPageIndex('B') !== pages[1]) return null;
      return [els.overlayPageA.getBoundingClientRect(), els.overlayPageB.getBoundingClientRect()];
    }
    if (!sidePage.isConnected) return null;
    const ref = sidePage.getBoundingClientRect();
    // Place the paired sheet in the selected pane's coordinates using the same alignment as overlay.
    return ['A', 'B'].map((docId, i) => {
      if (docId === reference) return ref;
      const direction = reference === 'A' ? 1 : -1;
      const scale = docs[docId].scale * state.zoom;
      const size = displayPageSize(docId, pages[i]);
      return {
        left: ref.left + direction * state.overlay.offsetX * state.zoom,
        top: ref.top + direction * state.overlay.offsetY * state.zoom,
        width: size.width * scale,
        height: size.height * scale,
      };
    });
  }

  return {
    element,
    measure() {
      const rects = pageRects();
      if (!rects || rects.some((rect) => !rect.width || !rect.height)) return null;
      if (reference) return rects[reference === 'A' ? 0 : 1];
      const [a, b] = rects;
      const left = Math.min(a.left, b.left);
      const top = Math.min(a.top, b.top);
      const right = Math.max(a.right, b.right);
      const bottom = Math.max(a.bottom, b.bottom);
      return { left, top, width: right - left, height: bottom - top };
    },
    plan(crop) {
      const rects = pageRects();
      const overlay = state.overlay;
      const inks = mode === 'overlay' ? INK_MODES.get(overlay.blend) : null;
      return {
        id: randomId(),
        crop,
        mode,
        blend: inks || mode === 'side' ? 'multiply' : overlay.blend,
        opacity: mode === 'side'
          ? [1, 1]
          : [overlay.visibleA ? overlay.opacityA : 0, overlay.visibleB ? overlay.opacityB : 0],
        sources: ['A', 'B'].map((docId, i) => ({
          pdf: files[i],
          name: docs[docId].name,
          page: pages[i],
          rect: rects[i],
          rotation: rotationFor(docId),
          ink: inks?.[i],
        })),
      };
    },
  };
}

/* -------------------------------------------------------------------------- */
/*                          interações de ponteiro                            */
/* -------------------------------------------------------------------------- */

function beginAreaDraw({ docId, pageIndex, rect, startX, startY }) {
  state.drawing = {
    docId,
    pageIndex,
    rect,
    startX,
    startY,
    currentX: startX,
    currentY: startY,
  };
  els.rubber.classList.remove('hidden');
  updateAreaDraw(startX, startY);
  document.body.style.cursor = 'crosshair';
}

function updateAreaDraw(clientX, clientY) {
  const draw = state.drawing;
  if (!draw) return;
  const { rect } = draw;
  const x1 = clamp(draw.startX, rect.left, rect.right);
  const y1 = clamp(draw.startY, rect.top, rect.bottom);
  const x2 = clamp(clientX, rect.left, rect.right);
  const y2 = clamp(clientY, rect.top, rect.bottom);
  draw.currentX = x2;
  draw.currentY = y2;
  els.rubber.style.left = `${Math.min(x1, x2)}px`;
  els.rubber.style.top = `${Math.min(y1, y2)}px`;
  els.rubber.style.width = `${Math.abs(x2 - x1)}px`;
  els.rubber.style.height = `${Math.abs(y2 - y1)}px`;
}

function finishAreaDraw() {
  const draw = state.drawing;
  state.drawing = null;
  els.rubber.classList.add('hidden');
  document.body.style.cursor = '';
  if (!draw) return;

  const { rect } = draw;
  const x1 = clamp(draw.startX, rect.left, rect.right);
  const y1 = clamp(draw.startY, rect.top, rect.bottom);
  const x2 = draw.currentX;
  const y2 = draw.currentY;
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const widthPx = Math.abs(x2 - x1);
  const heightPx = Math.abs(y2 - y1);

  if (widthPx < 6 || heightPx < 6) {
    toast('Arraste um retângulo um pouco maior para marcar a área.', 2200);
    return;
  }

  const x = (left - rect.left) / rect.width;
  const y = (top - rect.top) / rect.height;
  const w = widthPx / rect.width;
  const h = heightPx / rect.height;
  createAnnotation({ docId: draw.docId, page: draw.pageIndex, x, y, w, h });
}

function onOverlayPointerDown(event) {
  if (event.button !== 0 || state.calibrating) return;
  if (event.target.closest('button, a, input, select, textarea, label, .overlay-empty')) return;
  const vp = els.overlayViewport;

  if (state.tool === 'area') {
    const docId = state.activeDoc;
    const index = overlayPageIndex(docId);
    if (!docs[docId].pdf || index < 0) {
      toast(`O arquivo ${docId} não tem página visível para anotar.`);
      return;
    }
    const rect = docs[docId].overlay.pageEl.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) {
      toast(`Clique dentro da página do arquivo ${docId} para marcar a área.`);
      return;
    }
    event.preventDefault();
    beginAreaDraw({
      docId,
      pageIndex: index,
      rect,
      startX: event.clientX,
      startY: event.clientY,
    });
    return;
  }

  if (state.overlay.moveB && docs.B.pdf && overlayPageIndex('B') >= 0) {
    event.preventDefault();
    state.draggingB = {
      startX: event.clientX,
      startY: event.clientY,
      offsetX: state.overlay.offsetX,
      offsetY: state.overlay.offsetY,
    };
    vp.classList.add('is-panning');
    try {
      vp.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    return;
  }

  if (event.target.closest('.anno-box')) return;

  event.preventDefault();
  state.panning = {
    startX: event.clientX,
    startY: event.clientY,
    scrollLeft: vp.scrollLeft,
    scrollTop: vp.scrollTop,
  };
  vp.classList.add('is-panning');
  try {
    vp.setPointerCapture(event.pointerId);
  } catch {
    /* ignore */
  }
}

function onGlobalPointerMove(event) {
  if (state.drawing) {
    updateAreaDraw(event.clientX, event.clientY);
    return;
  }
  if (state.draggingB) {
    const dx = (event.clientX - state.draggingB.startX) / state.zoom;
    const dy = (event.clientY - state.draggingB.startY) / state.zoom;
    state.overlay.offsetX = state.draggingB.offsetX + dx;
    state.overlay.offsetY = state.draggingB.offsetY + dy;
    layoutOverlay();
    updateOffsetReadout();
  } else if (state.panning) {
    const vp = els.overlayViewport;
    vp.scrollLeft = state.panning.scrollLeft - (event.clientX - state.panning.startX);
    vp.scrollTop = state.panning.scrollTop - (event.clientY - state.panning.startY);
  }
}

function onGlobalPointerUp() {
  if (state.drawing) {
    finishAreaDraw();
  }
  if (state.draggingB) {
    state.draggingB = null;
    els.overlayViewport.classList.remove('is-panning');
    if (updateAnchorFromOffset()) {
      refreshMarkers();
      renderOverlayAnnotations();
    }
    savePairDebounced();
    refreshPins();
  }
  if (state.panning) {
    state.panning = null;
    els.overlayViewport.classList.remove('is-panning');
  }
  document.body.style.cursor = '';
}

function nudgeB(dxPx, dyPx) {
  if (state.mode !== 'overlay') return;
  state.overlay.offsetX += dxPx / state.zoom;
  state.overlay.offsetY += dyPx / state.zoom;
  if (updateAnchorFromOffset()) {
    refreshMarkers();
    renderOverlayAnnotations();
  }
  layoutOverlay();
  updateOffsetReadout();
  savePairDebounced();
}

function setupDropTarget(element, docId) {
  if (!element) return;
  const over = (event) => {
    event.preventDefault();
    event.stopPropagation();
    element.classList.add('drag-over');
  };
  const leave = () => element.classList.remove('drag-over');
  element.addEventListener('dragenter', over);
  element.addEventListener('dragover', over);
  element.addEventListener('dragleave', leave);
  element.addEventListener('drop', (event) => {
    event.preventDefault();
    event.stopPropagation();
    element.classList.remove('drag-over');
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (docId) {
      loadDoc(docId, file);
      return;
    }
    if (!docs.A.pdf) loadDoc('A', file);
    else if (!docs.B.pdf) loadDoc('B', file);
    else toast('Os dois arquivos já estão carregados. Use os campos A ou B no topo para substituir.');
  });
}

function setupFileInputs() {
  els.fileInputA.addEventListener('change', () => {
    const file = els.fileInputA.files?.[0];
    if (file) loadDoc('A', file);
    els.fileInputA.value = '';
  });
  els.fileInputB.addEventListener('change', () => {
    const file = els.fileInputB.files?.[0];
    if (file) loadDoc('B', file);
    els.fileInputB.value = '';
  });
  document.querySelectorAll('[data-open]').forEach((button) => {
    button.addEventListener('click', () => {
      const docId = button.dataset.open;
      const input = docId === 'A' ? els.fileInputA : els.fileInputB;
      input.click();
    });
  });
  setupDropTarget(els.slotA, 'A');
  setupDropTarget(els.slotB, 'B');
  setupDropTarget(els.emptyA, 'A');
  setupDropTarget(els.emptyB, 'B');
  setupDropTarget(els.overlayViewport, null);
  setupDropTarget(document.querySelector('.pane.doc-a'), 'A');
  setupDropTarget(document.querySelector('.pane.doc-b'), 'B');
}


/* -------------------------------------------------------------------------- */
/*                                  eventos                                   */
/* -------------------------------------------------------------------------- */

function goToPage(index, { silent = false } = {}) {
  const target = clamp(index, 0, pageTotal() - 1);
  state.page = target;
  updatePageUI();
  if (state.mode === 'overlay') {
    renderOverlay({ center: true });
  } else if (anyLoaded()) {
    scrollToPageBoth(target, { silent: true });
    renderVisiblePages('A');
    renderVisiblePages('B');
  }
  updatePageUI();
  if (!silent) savePairDebounced();
}

function setupEvents() {
  els.modeSideBtn.addEventListener('click', () => setMode('side'));
  els.modeOverlayBtn.addEventListener('click', () => setMode('overlay'));

  els.prevPage.addEventListener('click', () => goToPage(state.page - 1));
  els.nextPage.addEventListener('click', () => goToPage(state.page + 1));
  els.pageInput.addEventListener('change', () => {
    const value = Math.trunc(finite(els.pageInput.value, 1));
    goToPage(value - 1);
  });
  els.pageInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      els.pageInput.blur();
      const value = Math.trunc(finite(els.pageInput.value, 1));
      goToPage(value - 1);
    }
  });

  els.zoomOut.addEventListener('click', () => zoomBy(1 / 1.15));
  els.zoomIn.addEventListener('click', () => zoomBy(1.15));
  els.zoomLabel.addEventListener('click', recalcFit);
  els.fitBtn.addEventListener('click', recalcFit);

  els.syncBtn.addEventListener('click', () => {
    state.sync = !state.sync;
    updateSyncUI();
    saveUI();
    if (state.sync && bothLoaded() && state.mode === 'side') {
      syncFrom('A', true);
      toast('Rolagem sincronizada nos dois sentidos.');
    } else {
      toast('Rolagem independente.');
    }
  });

  els.calibrateBtn.addEventListener('click', startCalibration);
  els.calibCancel.addEventListener('click', () => cancelCalibration());
  for (const docId of ['A', 'B']) {
    const input = els[`calibPage${docId}`];
    const jump = () => {
      if (!state.calibrating || !docs[docId].pdf) return;
      const page = clamp(Math.trunc(finite(input.value, 1)) - 1, 0, docs[docId].numPages - 1);
      scrollToPage(docId, page);
      input.value = String(page + 1);
      refreshMarkers();
    };
    input.addEventListener('change', jump);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
        jump();
      }
    });
  }
  document.querySelectorAll('[data-rotate]').forEach((btn) => {
    btn.addEventListener('click', () => rotateDoc(btn.dataset.rotate));
  });
  document.querySelectorAll('[data-scale]').forEach((input) => {
    input.addEventListener('change', () => setDocScale(input.dataset.scale, input.value));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
        setDocScale(input.dataset.scale, input.value);
      }
    });
  });
  els.matchWidthBtn.addEventListener('click', matchPageWidth);
  els.resetGeometryBtn.addEventListener('click', resetGeometry);
  els.clearAnchorBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    clearAnchor();
  });
  els.anchorChip.addEventListener('click', clearAnchor);

  els.annotateBtn.addEventListener('click', () => {
    setTool(state.tool === 'area' ? 'select' : 'area');
  });
  els.palette.addEventListener('click', (event) => {
    const swatch = event.target.closest('.swatch');
    if (swatch) setActiveColor(swatch.dataset.color);
  });
  document.querySelectorAll('.seg-btn[data-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeDoc = btn.dataset.target;
      updateTargetUI();
    });
  });
  els.focusA.addEventListener('click', () => {
    state.activeDoc = 'A';
    updateTargetUI();
  });
  els.focusB.addEventListener('click', () => {
    state.activeDoc = 'B';
    updateTargetUI();
  });

  els.eyeA.addEventListener('click', () => {
    state.overlay.visibleA = !state.overlay.visibleA;
    applyOverlaySettings();
    savePairDebounced();
  });
  els.eyeB.addEventListener('click', () => {
    state.overlay.visibleB = !state.overlay.visibleB;
    applyOverlaySettings();
    savePairDebounced();
  });
  els.opacityA.addEventListener('input', () => {
    state.overlay.opacityA = clamp(Number(els.opacityA.value) / 100, 0, 1);
    els.opacityAVal.textContent = `${Math.round(state.overlay.opacityA * 100)}%`;
    applyOverlaySettings();
    state.savePairSoon();
    saveUI();
  });
  els.opacityB.addEventListener('input', () => {
    state.overlay.opacityB = clamp(Number(els.opacityB.value) / 100, 0, 1);
    els.opacityBVal.textContent = `${Math.round(state.overlay.opacityB * 100)}%`;
    applyOverlaySettings();
    state.savePairSoon();
    saveUI();
  });
  els.blendSelect.addEventListener('change', () => {
    const previous = state.overlay.blend;
    state.overlay.blend = BLENDS.has(els.blendSelect.value) ? els.blendSelect.value : 'multiply';
    if (INK_MODES.has(state.overlay.blend) && !INK_MODES.has(previous)) {
      // Full opacity makes the shared black strokes black and keeps paper white.
      state.overlay.opacityA = 1;
      state.overlay.opacityB = 1;
      toast('Cores: traços escuros coincidentes ficam escuros; traços exclusivos mantêm a cor da camada. Ajuste a opacidade se necessário.', 4500);
    }
    applyOverlayControlsUI();
    applyOverlaySettings();
    savePairDebounced();
    saveUI();
  });
  els.moveBBtn.addEventListener('click', () => {
    captureTool.cancel();
    state.overlay.moveB = !state.overlay.moveB;
    if (state.overlay.moveB && state.tool === 'area') setTool('select');
    updateMoveBUI();
    updateHint();
    if (state.overlay.moveB) {
      toast('Arraste a camada B. As setas ajustam 1 px; com Shift, 10 px.', 3600);
    }
  });
  els.alignBtn.addEventListener('click', alignToAnchor);

  els.sidebarToggle.addEventListener('click', () => setupSidebarOpen(!state.sidebarOpen));
  els.sidebarClose.addEventListener('click', () => {
    setupSidebarOpen(false);
    (state.menusHidden ? els.focusAnnotationsBtn : els.sidebarToggle).focus({ preventScroll: true });
  });
  els.hideMenusBtn.addEventListener('click', () => setMenusHidden(true));
  els.showMenusBtn.addEventListener('click', () => setMenusHidden(false));
  els.focusAnnotationsBtn.addEventListener('click', () => setupSidebarOpen(!state.focusAnnotationsOpen));
  els.exportBtn.addEventListener('click', exportAnnotations);
  els.importBtn.addEventListener('click', () => els.importInput.click());
  els.importInput.addEventListener('change', () => {
    const file = els.importInput.files?.[0];
    if (file) importAnnotations(file);
  });

  els.helpBtn.addEventListener('click', () => {
    if (typeof els.helpDialog.showModal === 'function' && !els.helpDialog.open) {
      els.helpDialog.showModal();
    }
  });
  els.helpClose.addEventListener('click', () => els.helpDialog.close());
  els.helpDialog.addEventListener('click', (event) => {
    if (event.target === els.helpDialog) els.helpDialog.close();
  });

  els.scrollA.addEventListener('scroll', () => onPaneScroll('A'), { passive: true });
  els.scrollB.addEventListener('scroll', () => onPaneScroll('B'), { passive: true });

  for (const docId of ['A', 'B']) {
    const scrollEl = docs[docId].scrollEl;
    scrollEl.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || state.calibrating || state.tool !== 'area') return;
      const pageEl = event.target.closest('.page');
      if (!pageEl) return;
      event.preventDefault();
      beginAreaDraw({
        docId,
        pageIndex: Number(pageEl.dataset.page),
        rect: pageEl.getBoundingClientRect(),
        startX: event.clientX,
        startY: event.clientY,
      });
    });
  }

  els.sideView.addEventListener('click', (event) => {
    if (!state.calibrating) return;
    const pageEl = event.target.closest('.page');
    if (!pageEl) return;
    event.preventDefault();
    handleCalibrationPoint(event, pageEl);
  });

  els.overlayViewport.addEventListener('pointerdown', onOverlayPointerDown);
  window.addEventListener('pointermove', onGlobalPointerMove);
  window.addEventListener('pointerup', onGlobalPointerUp);
  window.addEventListener('pointercancel', onGlobalPointerUp);

  els.workspace.addEventListener('click', (event) => {
    if (state.calibrating || captureTool.active) return;
    const box = event.target.closest('.anno-box');
    if (box) {
      event.stopPropagation();
      selectAnnotation(box.dataset.id);
    }
  });

  els.workspace.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12);
    },
    { passive: false },
  );

  window.addEventListener('resize', () => {
    if (state.mode === 'overlay') {
      layoutOverlay();
      refreshAllAnnotationLayers();
    }
    if (state.fitWidth) recalcFit();
  });

  window.addEventListener('keydown', (event) => {
    if (els.reportDialog.open) return;
    const target = event.target;
    const typing =
      target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]');

    if (event.key === 'Escape') {
      if (typing) {
        target.blur();
        return;
      }
      if (els.helpDialog.open) {
        els.helpDialog.close();
        return;
      }
      if (state.calibrating) {
        cancelCalibration();
        return;
      }
      if (captureTool.active) {
        captureTool.cancel();
        return;
      }
      if (state.drawing) {
        state.drawing = null;
        els.rubber.classList.add('hidden');
        document.body.style.cursor = '';
        return;
      }
      if (state.tool === 'area') {
        setTool('select');
        return;
      }
      if (state.selectedId) {
        state.selectedId = null;
        refreshAllAnnotationLayers();
        updateAnnoList();
      }
      return;
    }

    if (typing || event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === '1') {
      setMode('side');
      return;
    }
    if (event.key === '2') {
      setMode('overlay');
      return;
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomBy(1.15);
      return;
    }
    if (event.key === '-') {
      event.preventDefault();
      zoomBy(1 / 1.15);
      return;
    }
    if (event.key === '0') {
      event.preventDefault();
      recalcFit();
      return;
    }
    if (event.key.toLowerCase() === 's' && state.mode === 'side') {
      els.syncBtn.click();
      return;
    }
    if (event.key.toLowerCase() === 'c') {
      startCalibration();
      return;
    }
    if (event.key.toLowerCase() === 'a') {
      setTool(state.tool === 'area' ? 'select' : 'area');
      return;
    }
    if (event.key === '?') {
      if (!els.helpDialog.open) els.helpDialog.showModal();
      return;
    }
    if (event.key === 'PageDown') {
      event.preventDefault();
      goToPage(state.page + 1);
      return;
    }
    if (event.key === 'PageUp') {
      event.preventDefault();
      goToPage(state.page - 1);
      return;
    }

    if (state.mode === 'overlay' && state.overlay.moveB) {
      const amount = event.shiftKey ? 10 : 1;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        nudgeB(-amount, 0);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        nudgeB(amount, 0);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        nudgeB(0, -amount);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        nudgeB(0, amount);
      }
    }
  });

  window.addEventListener('beforeunload', () => {
    state.saveAnnotationsSoon.flush();
    state.savePairSoon.flush();
    saveUI();
  });
}

/* -------------------------------------------------------------------------- */
/*                                   start                                    */
/* -------------------------------------------------------------------------- */

function init() {
  if (!localStorage.getItem(UI_KEY)) {
    // primeira visita: mantém os padrões definidos no HTML
  }
  setTool('select');
  updateAllUI();
  setActiveColor(state.color);
  setupFileInputs();
  setupEvents();
  updateAnnoList();
  updatePageUI();
  updateSyncUI();
  updateMoveBUI();
  updateOffsetReadout();

  if (state.mode === 'overlay') {
    els.sideView.classList.add('hidden');
    els.overlayView.classList.remove('hidden');
    setMode('overlay', { internal: true, force: true });
  } else {
    els.sideView.classList.remove('hidden');
    els.overlayView.classList.add('hidden');
    updateModeUI();
  }

  window.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types?.includes('Files')) event.preventDefault();
  });
  window.addEventListener('drop', (event) => {
    if (event.dataTransfer?.files?.length) event.preventDefault();
  });
}

const reports = setupReportCaptures({
  dialog: els.reportDialog,
  getLoadedPair: () => bothLoaded() ? [docs.A.name, docs.B.name] : null,
  toast,
});
const captureTool = setupCaptureSelection({
  workspace: els.workspace,
  activate: activateCapture,
  getSurface: getCaptureSurface,
  register: registerCapture,
  openReport: reports.open,
  toast,
});

init();
