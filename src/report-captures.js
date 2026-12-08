const CAPTURE_DB = 'parpdf:report-captures';
const STORE = 'captures';
const DEFAULT_PRESENTATION = { offsetX: 12, offsetY: 0, arrow: false, border: false };

let database;

function accessStore(mode, operation) {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(CAPTURE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        database = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    database = undefined;
    throw error;
  });
  return database.then((db) => new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = operation(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error || request.error || new Error('Transação interrompida'));
  }));
}

function png(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PNG indisponível')), 'image/png');
  });
}

function applyInk(context, width, height, ink) {
  if (!ink) return;
  const image = context.getImageData(0, 0, width, height);
  const pixels = image.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const luminance = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
    pixels[i] = ink === 'red' ? 255 : luminance;
    pixels[i + 1] = luminance;
    pixels[i + 2] = ink === 'blue' ? 255 : luminance;
  }
  context.putImageData(image, 0, 0);
}

async function renderLayer(source, crop, density, width, height) {
  const left = (source.rect.left - crop.left) * density;
  const top = (source.rect.top - crop.top) * density;
  const x = Math.max(0, Math.floor(left));
  const y = Math.max(0, Math.floor(top));
  const tileWidth = Math.min(width, Math.ceil(left + source.rect.width * density)) - x;
  const tileHeight = Math.min(height, Math.ceil(top + source.rect.height * density)) - y;
  if (tileWidth <= 0 || tileHeight <= 0) return null;

  const page = await source.pdf.getPage(source.page + 1);
  const rotation = (page.rotate + source.rotation) % 360;
  const unitViewport = page.getViewport({ scale: 1, rotation });
  const viewport = page.getViewport({ scale: (source.rect.width * density) / unitViewport.width, rotation });
  const canvas = document.createElement('canvas');
  canvas.width = tileWidth;
  canvas.height = tileHeight;
  try {
    await page.render({ canvas, viewport, transform: [1, 0, 0, 1, left - x, top - y] }).promise;
    applyInk(canvas.getContext('2d'), tileWidth, tileHeight, source.ink);
    return { x, y, blob: await png(canvas) };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function drawLayer(context, capture, images, index, x, y) {
  const image = images[index];
  if (!image) return;
  const layer = capture.layers[index];
  context.drawImage(image, x + layer.x, y + layer.y);
}

function drawSideBySide(context, capture, images, gap) {
  const { width, height, presentation } = capture;
  const right = width + gap;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, right + width, height);
  drawLayer(context, capture, images, 0, 0, 0);
  drawLayer(context, capture, images, 1, right, 0);

  const thickness = Math.min(width / 2, height / 4, Math.max(4, width * 0.012));
  context.lineWidth = thickness;
  context.strokeStyle = '#162332';
  context.lineCap = 'round';
  context.lineJoin = 'round';
  if (presentation.border) {
    const inset = thickness / 2;
    context.strokeRect(inset, inset, width - thickness, height - thickness);
    context.strokeRect(right + inset, inset, width - thickness, height - thickness);
  }
  if (presentation.arrow) {
    const start = width + gap * 0.25;
    const end = right - gap * 0.25;
    const middle = height / 2;
    const head = Math.min(gap * 0.18, height * 0.25);
    context.beginPath();
    context.moveTo(start, middle);
    context.lineTo(end, middle);
    context.moveTo(end - head, middle - head);
    context.lineTo(end, middle);
    context.lineTo(end - head, middle + head);
    context.stroke();
  }
}

function drawPresentation(canvas, capture, images) {
  const { width, height, presentation } = capture;
  if (presentation.layout === 'side') {
    const gap = presentation.arrow ? Math.max(48, Math.round(width * 0.16)) : Math.max(12, Math.round(width * 0.03));
    canvas.width = width * 2 + gap;
    canvas.height = height;
    drawSideBySide(canvas.getContext('2d'), capture, images, gap);
    return;
  }

  const shifted = presentation.layout === 'offset';
  const dx = shifted ? Math.round((presentation.offsetX * width) / 100) : 0;
  const dy = shifted ? Math.round((presentation.offsetY * height) / 100) : 0;
  const x = Math.max(0, -dx);
  const y = Math.max(0, -dy);
  canvas.width = width + Math.abs(dx);
  canvas.height = height + Math.abs(dy);
  const context = canvas.getContext('2d');
  context.globalAlpha = capture.opacity[0];
  drawLayer(context, capture, images, 0, x, y);
  context.globalAlpha = capture.opacity[1];
  context.globalCompositeOperation = capture.blend === 'normal' ? 'source-over' : capture.blend;
  drawLayer(context, capture, images, 1, x + dx, y + dy);
  // The viewer blends into an isolated group before placing it over its background.
  context.globalCompositeOperation = 'destination-over';
  context.globalAlpha = 1;
  context.fillStyle = capture.mode === 'overlay' ? '#080d13' : '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
}

export async function registerCapture({ id, crop, sources, mode, blend, opacity }) {
  const longest = Math.max(crop.width, crop.height);
  const density = Math.min(
    Math.max(2, 1_200 / longest),
    2_400 / longest,
    Math.sqrt(4_000_000 / (crop.width * crop.height)),
  );
  const width = Math.max(1, Math.round(crop.width * density));
  const height = Math.max(1, Math.round(crop.height * density));
  const layers = await Promise.all(sources.map((source) => renderLayer(source, crop, density, width, height)));
  const capture = {
    id,
    createdAt: Date.now(),
    docs: sources.map(({ name, page }) => ({ name, page: page + 1 })),
    width,
    height,
    layers,
    mode,
    blend,
    opacity,
    presentation: { ...DEFAULT_PRESENTATION, layout: mode === 'overlay' ? 'overlay' : 'side' },
  };
  await accessStore('readwrite', (store) => store.put(capture));
  return capture.id;
}

export function setupReportCaptures({ dialog, getLoadedPair, toast }) {
  const $ = (id) => document.getElementById(id);
  const editor = $('reportEditor');
  const status = $('reportStatus');
  const entryName = $('reportEntry');
  const list = $('reportList');
  const fileTemplate = $('reportFileTemplate');
  const layout = $('reportLayout');
  const offsetX = $('reportOffsetX');
  const offsetY = $('reportOffsetY');
  const arrow = $('reportArrow');
  const border = $('reportBorder');
  const preview = $('reportPreview');
  const download = $('downloadCaptureBtn');
  const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });
  let current = null;
  let images = [];
  let revision = 0;

  function clearPreview() {
    for (const image of images) image?.close();
    images = [];
    preview.width = 1;
    preview.height = 1;
    download.disabled = true;
  }

  function clearSelection() {
    revision += 1;
    current = null;
    entryName.value = '';
    editor.classList.add('hidden');
    clearPreview();
  }

  function updatePreview() {
    const { presentation } = current;
    layout.value = presentation.layout;
    offsetX.value = presentation.offsetX;
    offsetY.value = presentation.offsetY;
    arrow.checked = presentation.arrow;
    border.checked = presentation.border;
    $('reportOffsetOptions').classList.toggle('hidden', presentation.layout !== 'offset');
    $('reportSideOptions').classList.toggle('hidden', presentation.layout !== 'side');
    if (images.length) {
      drawPresentation(preview, current, images);
      download.disabled = false;
    }
  }

  async function selectCapture(capture, button) {
    const token = ++revision;
    clearPreview();
    current = capture;
    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    button.setAttribute('aria-current', 'true');
    entryName.value = button.querySelector('.report-file-name').textContent;
    editor.classList.remove('hidden');
    layout.options[0].textContent = capture.mode === 'overlay' ? 'Sobreposição original' : 'Sobreposição';
    status.textContent = 'Preparando a prévia…';
    updatePreview();
    try {
      // Decode separately so each successful decode can be released even if one fails.
      const decoded = await Promise.allSettled(capture.layers.map((layer) => layer ? createImageBitmap(layer.blob) : null));
      const loaded = decoded.map((result) => result.status === 'fulfilled' ? result.value : null);
      const failed = decoded.some((result) => result.status === 'rejected');
      if (token !== revision || failed) {
        for (const image of loaded) image?.close();
        if (token === revision) status.textContent = 'Não foi possível abrir a prévia.';
        return;
      }
      images = loaded;
      status.textContent = '';
      updatePreview();
    } catch (error) {
      if (token === revision) status.textContent = 'Não foi possível abrir a prévia.';
      console.error(error);
    }
  }

  async function deleteCapture(capture, name, row, button, emptyMessage) {
    if (!window.confirm(`Excluir “${name}”?`)) return;
    button.disabled = true;
    try {
      await accessStore('readwrite', (store) => store.delete(capture.id));
    } catch (error) {
      button.disabled = false;
      if (row.isConnected) status.textContent = 'Não foi possível excluir a captura.';
      console.error(error);
      return;
    }
    if (!row.isConnected) return;
    const neighbor = row.nextElementSibling || row.previousElementSibling;
    if (current?.id === capture.id) {
      clearSelection();
      status.textContent = '';
    }
    if (document.activeElement === button || document.activeElement === document.body) {
      (neighbor?.querySelector('.report-file') || entryName).focus();
    }
    row.remove();
    if (!list.childElementCount) status.textContent = emptyMessage;
  }

  function makeFileRow(capture, emptyMessage) {
    const row = fileTemplate.content.firstElementChild.cloneNode(true);
    const button = row.querySelector('.report-file');
    const deleteButton = row.querySelector('.report-delete');
    const name = `Captura ${date.format(capture.createdAt)}`;
    row.querySelector('.report-file-name').textContent = name;
    const sources = capture.docs.map(({ name, page }, i) => `${i === 0 ? 'A' : 'B'}: ${name} (p. ${page})`);
    row.querySelectorAll('.report-file-source').forEach((source, i) => {
      source.textContent = sources[i];
    });
    button.title = sources.join('\n');
    button.addEventListener('click', () => selectCapture(capture, button));
    deleteButton.title = 'Excluir captura';
    deleteButton.setAttribute('aria-label', `Excluir ${name.toLowerCase()}`);
    deleteButton.addEventListener('click', () => deleteCapture(capture, name, row, deleteButton, emptyMessage));
    return row;
  }

  async function open(id) {
    if (!dialog.open) dialog.showModal();
    clearSelection();
    const token = revision;
    list.replaceChildren();
    status.textContent = 'Carregando capturas…';
    const pair = getLoadedPair();
    const emptyMessage = pair
      ? 'Nenhuma captura para os PDFs carregados.'
      : 'Nenhuma captura registrada. Use “Capturar área” para começar.';
    try {
      const saved = await accessStore('readonly', (store) => store.getAll());
      if (revision !== token || !dialog.open) return;
      const captures = pair ? saved.filter((capture) => pair.every((name, i) => capture.docs[i].name === name)) : saved;
      if (!captures.length) {
        status.textContent = emptyMessage;
        return;
      }
      captures.sort((a, b) => b.createdAt - a.createdAt);
      const rows = captures.map((capture) => makeFileRow(capture, emptyMessage));
      list.replaceChildren(...rows);
      const index = captures.findIndex((capture) => capture.id === id);
      if (index >= 0) {
        await selectCapture(captures[index], rows[index].querySelector('.report-file'));
      } else {
        status.textContent = '';
      }
    } catch (error) {
      if (revision === token) status.textContent = 'Não foi possível carregar as capturas salvas.';
      console.error(error);
    }
  }

  function boundedOffset(input) {
    return Math.min(100, Math.max(-100, Math.round(Number(input.value) || 0)));
  }

  async function savePresentation() {
    if (!current) return;
    const capture = current;
    const presentation = {
      layout: layout.value,
      offsetX: boundedOffset(offsetX),
      offsetY: boundedOffset(offsetY),
      arrow: arrow.checked,
      border: border.checked,
    };
    capture.presentation = presentation;
    updatePreview();
    try {
      await accessStore('readwrite', (store) => {
        const request = store.get(capture.id);
        request.onsuccess = () => {
          const saved = request.result;
          if (saved) store.put({ ...saved, presentation });
        };
        return request;
      });
    } catch (error) {
      if (current === capture) status.textContent = 'Não foi possível salvar as opções da apresentação.';
      console.error(error);
    }
  }

  $('reportCapturesBtn').addEventListener('click', () => open());
  dialog.addEventListener('close', () => {
    clearSelection();
    list.replaceChildren();
  });
  list.addEventListener('keydown', (event) => {
    const direction = event.key === 'ArrowDown' ? 'nextElementSibling' : event.key === 'ArrowUp' ? 'previousElementSibling' : null;
    const button = event.target.closest('.report-file');
    if (!direction || !button) return;
    event.preventDefault();
    const next = button.parentElement[direction]?.querySelector('.report-file');
    if (!next) return;
    next.focus();
    next.click();
  });
  for (const field of [layout, offsetX, offsetY, arrow, border]) {
    field.addEventListener('change', savePresentation);
  }
  download.addEventListener('click', async () => {
    if (!current || download.disabled) return;
    const name = `parpdf-captura-${new Date(current.createdAt).toISOString().replaceAll(':', '-').slice(0, 19)}.png`;
    try {
      const url = URL.createObjectURL(await png(preview));
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (error) {
      if (dialog.open) status.textContent = 'Não foi possível baixar o PNG.';
      else toast('Não foi possível baixar o PNG.');
      console.error(error);
    }
  });

  return {
    open,
    refresh() {
      if (dialog.open) open(current?.id);
    },
  };
}
