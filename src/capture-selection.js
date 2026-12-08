const MIN_SIZE = 6;
const MARK_HINT = 'Arraste para selecionar o trecho dos PDFs.';
const ADJUST_HINT = 'Arraste o recorte para mover ou ajuste pelos cantos.';
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function pointInFrame(event, frame) {
  return {
    x: clamp((event.clientX - frame.left) / frame.width, 0, 1),
    y: clamp((event.clientY - frame.top) / frame.height, 0, 1),
  };
}

function adjustBox(box, handle, dx, dy, frame) {
  if (handle === 'move') {
    const x = clamp(box.x + dx, 0, 1 - box.w);
    const y = clamp(box.y + dy, 0, 1 - box.h);
    return { ...box, x, y };
  }
  const minW = Math.min(box.w, MIN_SIZE / frame.width);
  const minH = Math.min(box.h, MIN_SIZE / frame.height);
  let { x, y } = box;
  let right = x + box.w;
  let bottom = y + box.h;
  if (handle.includes('w')) x = clamp(x + dx, 0, right - minW);
  if (handle.includes('e')) right = clamp(right + dx, x + minW, 1);
  if (handle.includes('n')) y = clamp(y + dy, 0, bottom - minH);
  if (handle.includes('s')) bottom = clamp(bottom + dy, y + minH, 1);
  return { x, y, w: right - x, h: bottom - y };
}

export function setupCaptureSelection({ workspace, activate, getSurface, register, openReport, toast }) {
  const toolButton = document.getElementById('captureToolBtn');
  const actions = document.getElementById('captureActions');
  const hint = document.getElementById('captureHint');
  const confirm = document.getElementById('confirmCaptureBtn');
  const cancelButton = document.getElementById('cancelCaptureBtn');
  const region = document.createElement('div');
  region.className = 'capture-region';
  region.tabIndex = 0;
  region.setAttribute('role', 'group');
  region.setAttribute('aria-label', 'Recorte da captura. Use as setas para mover e Shift com as setas para redimensionar.');
  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    const handle = document.createElement('span');
    handle.className = 'capture-handle';
    handle.dataset.corner = corner;
    region.append(handle);
  }

  let active = false;
  let busy = false;
  let surface = null;
  let box = null;
  let drag = null;

  function refresh() {
    const frame = surface?.measure();
    if (!frame) {
      region.remove();
      box = null;
      surface = null;
      drag = null;
    } else if (box) {
      const host = surface.element.getBoundingClientRect();
      region.style.left = `${frame.left - host.left + box.x * frame.width}px`;
      region.style.top = `${frame.top - host.top + box.y * frame.height}px`;
      region.style.width = `${box.w * frame.width}px`;
      region.style.height = `${box.h * frame.height}px`;
      if (region.parentElement !== surface.element) surface.element.append(region);
    }
    const message = busy ? 'Registrando captura…' : box && !drag ? ADJUST_HINT : MARK_HINT;
    if (hint.textContent !== message) hint.textContent = message;
    confirm.disabled = busy || Boolean(drag) || !box;
    cancelButton.disabled = busy;
  }

  function cancel() {
    active = false;
    surface = null;
    refresh();
    actions.classList.add('hidden');
    workspace.classList.remove('tool-capture');
    toolButton.classList.remove('is-active');
    toolButton.setAttribute('aria-pressed', 'false');
  }

  function cancelFromButton() {
    cancel();
    toolButton.focus({ preventScroll: true });
  }

  toolButton.addEventListener('click', () => {
    if (busy) return;
    if (active) {
      cancelFromButton();
      return;
    }
    if (!activate()) return;
    active = true;
    refresh();
    actions.classList.remove('hidden');
    workspace.classList.add('tool-capture');
    toolButton.classList.add('is-active');
    toolButton.setAttribute('aria-pressed', 'true');
  });
  cancelButton.addEventListener('click', cancelFromButton);

  workspace.addEventListener('pointerdown', (event) => {
    if (!active || busy || drag || event.button !== 0) return;
    const adjusting = region.contains(event.target);
    const targetSurface = adjusting ? surface : getSurface(event.target);
    const frame = targetSurface?.measure();
    if (!frame) return;
    if (!adjusting && (event.clientX < frame.left || event.clientX > frame.left + frame.width ||
        event.clientY < frame.top || event.clientY > frame.top + frame.height)) return;

    event.preventDefault();
    event.stopPropagation();
    surface = targetSurface;
    const start = pointInFrame(event, frame);
    const handle = adjusting ? event.target.dataset.corner || 'move' : 'draw';
    if (!adjusting) box = { ...start, w: 0, h: 0 };
    drag = { pointerId: event.pointerId, start, handle, original: adjusting ? box : null };
    try {
      workspace.setPointerCapture(event.pointerId);
    } catch {
      // Window-level listeners still cover movement within the browser.
    }
    refresh();
  }, true);

  function move(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const frame = surface.measure();
    if (!frame) {
      refresh();
      return;
    }
    const { x, y } = pointInFrame(event, frame);
    const { start, handle, original } = drag;
    if (handle === 'draw') {
      box = { x: Math.min(start.x, x), y: Math.min(start.y, y), w: Math.abs(x - start.x), h: Math.abs(y - start.y) };
    } else {
      box = adjustBox(original, handle, x - start.x, y - start.y, frame);
    }
    refresh();
  }

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    move(event);
    const frame = surface?.measure();
    if (!frame || box.w * frame.width < MIN_SIZE || box.h * frame.height < MIN_SIZE) {
      box = null;
      region.remove();
    }
    drag = null;
    refresh();
    if (box) region.focus({ preventScroll: true });
  });
  window.addEventListener('pointercancel', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    box = drag.original;
    if (!box) region.remove();
    drag = null;
    refresh();
  });
  region.addEventListener('keydown', (event) => {
    const offsets = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const step = offsets[event.key];
    if (!step || busy || drag) return;
    const frame = surface?.measure();
    if (!frame) return;
    event.preventDefault();
    event.stopPropagation();
    box = adjustBox(box, event.shiftKey ? 'se' : 'move', step[0] / frame.width, step[1] / frame.height, frame);
    refresh();
  });
  confirm.addEventListener('click', async () => {
    const frame = surface?.measure();
    if (!frame || !box || busy || drag) return;
    busy = true;
    refresh();
    try {
      const crop = {
        left: frame.left + box.x * frame.width,
        top: frame.top + box.y * frame.height,
        width: box.w * frame.width,
        height: box.h * frame.height,
      };
      const id = await register(surface.plan(crop));
      const show = active;
      cancel();
      if (show) openReport(id);
      else toast('Captura registrada.');
    } catch (error) {
      console.error(error);
      toast('Não foi possível registrar a captura. Tente novamente.');
    } finally {
      busy = false;
      refresh();
    }
  });

  return { cancel, refresh, get active() { return active; } };
}
