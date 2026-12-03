'use strict';
/* Signaturverktøy – Ranheim Kraft
   Alt kjører i nettleseren. Ingen data sendes til noen server. */

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const state = { source: null, sourceName: '', tab: 'draw', exp: null, expToken: 0, libSel: null };

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function newCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

/* ------------------------------------------------------------------
   Felles: beskjær et canvas til det synlige (alpha > terskel)
------------------------------------------------------------------ */
function trimCanvas(c, thr = 24) {
  const w = c.width, h = c.height;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let minx = w, miny = h, maxx = -1, maxy = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > thr) {
        if (x < minx) minx = x; if (x > maxx) maxx = x;
        if (y < miny) miny = y; if (y > maxy) maxy = y;
      }
    }
  }
  if (maxx < 0) return null;
  const ow = maxx - minx + 1, oh = maxy - miny + 1;
  const out = newCanvas(ow, oh);
  out.getContext('2d').drawImage(c, minx, miny, ow, oh, 0, 0, ow, oh);
  return out;
}

/* ==================================================================
   1. TEGNING
================================================================== */
const pad = $('#pad');
const pctx = pad.getContext('2d');
const draw = { strokes: [], redo: [], cur: null, backup: null, color: '#111111', width: 4,
               penOnly: false, guide: true, lastW: 0 };

function renderStroke(ctx, st, ox, oy, k) {
  const P = st.pts;
  const X = p => (p.x + ox) * k, Y = p => (p.y + oy) * k;
  const W = p => Math.max(0.6, st.width * p.m * k);
  ctx.strokeStyle = st.color; ctx.fillStyle = st.color;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (P.length === 1) {
    ctx.beginPath(); ctx.arc(X(P[0]), Y(P[0]), W(P[0]) / 2, 0, Math.PI * 2); ctx.fill(); return;
  }
  let sx = X(P[0]), sy = Y(P[0]);
  for (let i = 1; i < P.length - 1; i++) {
    const ex = (X(P[i]) + X(P[i + 1])) / 2, ey = (Y(P[i]) + Y(P[i + 1])) / 2;
    ctx.lineWidth = W(P[i]);
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(X(P[i]), Y(P[i]), ex, ey); ctx.stroke();
    sx = ex; sy = ey;
  }
  const L = P[P.length - 1];
  ctx.lineWidth = W(L);
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(X(L), Y(L)); ctx.stroke();
}

// Når tegneflaten endrer størrelse (fullskjerm, rotering) flyttes strekene til midten,
// og skaleres ned bare hvis de ellers ikke får plass.
function fitStrokes(w, h) {
  const all = [...draw.strokes, ...draw.redo, ...(draw.backup || [])];
  if (!all.length) return;
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const st of all) for (const p of st.pts) {
    minx = Math.min(minx, p.x); maxx = Math.max(maxx, p.x);
    miny = Math.min(miny, p.y); maxy = Math.max(maxy, p.y);
  }
  const bw = maxx - minx, bh = maxy - miny;
  const f = Math.min(1, (w * 0.9) / Math.max(bw, 1), (h * 0.9) / Math.max(bh, 1));
  const ox = (w - bw * f) / 2, oy = (h - bh * f) / 2;
  for (const st of all) {
    st.width *= f;
    for (const p of st.pts) { p.x = (p.x - minx) * f + ox; p.y = (p.y - miny) * f + oy; }
  }
}

function resizePad() {
  const w = pad.clientWidth, h = pad.clientHeight;   // upåvirket av CSS-rotering
  if (w < 10 || h < 10) return;
  const dpr = window.devicePixelRatio || 1;
  if (draw.lastW && (Math.abs(w - draw.lastW) > 2 || Math.abs(h - draw.lastH) > 2)) fitStrokes(w, h);
  draw.lastW = w; draw.lastH = h;
  pad.width = Math.round(w * dpr);
  pad.height = Math.round(h * dpr);
  pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  redrawPad();
}

function redrawPad() {
  const r = { width: pad.clientWidth, height: pad.clientHeight };
  pctx.clearRect(0, 0, r.width, r.height);
  if (draw.guide) {
    const y = r.height * 0.72;
    pctx.save();
    pctx.strokeStyle = '#c3ced4'; pctx.lineWidth = 1.5; pctx.setLineDash([6, 6]);
    pctx.beginPath(); pctx.moveTo(52, y); pctx.lineTo(r.width - 24, y); pctx.stroke();
    pctx.setLineDash([]); pctx.fillStyle = '#9fb0b8'; pctx.font = '22px system-ui,sans-serif';
    pctx.fillText('✗', 20, y + 2);
    pctx.restore();
  }
  for (const st of draw.strokes) renderStroke(pctx, st, 0, 0, 1);
  if (draw.cur) renderStroke(pctx, draw.cur, 0, 0, 1);
  $('#padhint').style.display = (draw.strokes.length || draw.cur) ? 'none' : '';
}

function addPoint(st, e) {
  const r = pad.getBoundingClientRect();
  // i rotert visning (90° med klokka) må skjermkoordinatene roteres tilbake
  const x = fsm.rot ? e.clientY - r.top : e.clientX - r.left;
  const y = fsm.rot ? r.right - e.clientX : e.clientY - r.top;
  const t = e.timeStamp;
  const pts = st.pts, last = pts[pts.length - 1];
  let m = 1;
  if (last) {
    const dist = Math.hypot(x - last.x, y - last.y);
    if (dist < 1.2) return;
    if (e.pointerType === 'pen' && e.pressure > 0) {
      m = last.m * 0.5 + (0.35 + 1.3 * e.pressure) * 0.5;
    } else {
      const v = dist / Math.max(1, t - last.t);              // px per ms
      const target = clamp(1.45 - v * 0.8, 0.55, 1.25);      // raskt = tynnere, som ekte penn
      m = last.m * 0.75 + target * 0.25;
    }
  } else if (e.pointerType === 'pen' && e.pressure > 0) {
    m = 0.35 + 1.3 * e.pressure;
  }
  pts.push({ x, y, m, t });
}

pad.addEventListener('pointerdown', e => {
  if (draw.penOnly && e.pointerType === 'touch') return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (draw.cur) return;
  e.preventDefault();
  pad.setPointerCapture(e.pointerId);
  draw.cur = { color: draw.color, width: draw.width, pts: [], pid: e.pointerId };
  addPoint(draw.cur, e);
  redrawPad();
});
pad.addEventListener('pointermove', e => {
  if (!draw.cur || e.pointerId !== draw.cur.pid) return;
  e.preventDefault();
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const ev of (evs.length ? evs : [e])) addPoint(draw.cur, ev);
  redrawPad();
});
function endStroke(e) {
  if (!draw.cur || e.pointerId !== draw.cur.pid) return;
  if (draw.cur.pts.length) { draw.strokes.push(draw.cur); draw.redo = []; draw.backup = null; }
  draw.cur = null;
  redrawPad(); drawChanged();
}
pad.addEventListener('pointerup', endStroke);
pad.addEventListener('pointercancel', endStroke);
pad.addEventListener('contextmenu', e => e.preventDefault());

function strokesToCanvas() {
  if (!draw.strokes.length) return null;
  let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
  for (const st of draw.strokes) {
    const h = st.width * 0.7 + 1;
    for (const p of st.pts) {
      minx = Math.min(minx, p.x - h); maxx = Math.max(maxx, p.x + h);
      miny = Math.min(miny, p.y - h); maxy = Math.max(maxy, p.y + h);
    }
  }
  const bw = maxx - minx, bh = maxy - miny;
  // høy oppløsning så signaturen kan skaleres opp/ned uten å bli uskarp
  const k = clamp(1800 / Math.max(bw, 1), 1, 10);
  const c = newCanvas(Math.max(1, Math.ceil(bw * k)), Math.max(1, Math.ceil(bh * k)));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  for (const st of draw.strokes) renderStroke(ctx, st, -minx, -miny, k);
  return c;
}
function drawChanged() {
  const c = strokesToCanvas();
  setSource(c, 'draw');
  updateDrawButtons();
}
function updateDrawButtons() {
  $('#undo').disabled = $('#fsUndo').disabled = !draw.strokes.length && !draw.backup;
  $('#redo').disabled = $('#fsRedo').disabled = !draw.redo.length;
  $('#clear').disabled = $('#fsClear').disabled = !draw.strokes.length;
}

$('#undo').onclick = () => {
  if (draw.strokes.length) draw.redo.push(draw.strokes.pop());
  else if (draw.backup) { draw.strokes = draw.backup; draw.backup = null; }
  redrawPad(); drawChanged();
};
$('#redo').onclick = () => {
  if (draw.redo.length) draw.strokes.push(draw.redo.pop());
  redrawPad(); drawChanged();
};
$('#clear').onclick = () => {
  if (!draw.strokes.length) return;
  draw.backup = draw.strokes; draw.strokes = []; draw.redo = [];
  redrawPad(); drawChanged();
  toast('Slettet – trykk Angre for å hente tilbake');
};
function setWidth(v) {
  draw.width = clamp(v, 1, 14);
  $('#thick').value = draw.width;
  $('#thickVal').textContent = draw.width;
  $('#fsThick').textContent = draw.width;
}
function setColor(color, el) {
  draw.color = color;
  $$('.sw').forEach(x => x.classList.toggle('active', x === el || x.dataset.color === color));
}
$('#thick').oninput = e => setWidth(+e.target.value);
$('#guide').onchange = e => { draw.guide = e.target.checked; redrawPad(); };
$('#penOnly').onchange = e => { draw.penOnly = e.target.checked; };
$$('.sw[data-color]').forEach(b => b.onclick = () => setColor(b.dataset.color, b));
$('#customColor').oninput = e => setColor(e.target.value, e.target.parentElement);

/* ---------- Fullskjerm med rotering ----------
   Et eget lag som dekker hele skjermen (virker også på iPhone). Står telefonen
   i høydeformat, roteres tegneflaten 90° så signaturen får den lange siden. */
const fsm = { on: false, rot: false, flip: false };
const fsPanel = $('#panel-draw');

function layoutFs() {
  if (!fsm.on) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  const portrait = vh > vw;
  fsm.rot = portrait !== fsm.flip;          // auto i høydeformat, «Roter» snur valget
  fsPanel.classList.toggle('rot', fsm.rot);
  fsPanel.style.width = (fsm.rot ? vh : vw) + 'px';
  fsPanel.style.height = (fsm.rot ? vw : vh) + 'px';
  fsPanel.style.left = (fsm.rot ? vw : 0) + 'px';
  resizePad();
}
function openFs() {
  if (fsm.on) return;
  fsm.on = true; fsm.flip = false;
  fsPanel.classList.add('fs-mode');
  document.documentElement.classList.add('noscroll');
  history.pushState({ fs: true }, '');      // tilbake-knappen lukker fullskjerm
  const root = document.documentElement;
  if (root.requestFullscreen) root.requestFullscreen().catch(() => {});
  layoutFs();
}
function closeFs(fromHistory) {
  if (!fsm.on) return;
  fsm.on = false; fsm.rot = false;
  fsPanel.classList.remove('fs-mode', 'rot');
  fsPanel.removeAttribute('style');
  document.documentElement.classList.remove('noscroll');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (!fromHistory && history.state && history.state.fs) history.back();
  resizePad();
}
$('#fs').onclick = openFs;
$('#fsDone').onclick = () => closeFs();
$('#fsRotate').onclick = () => { fsm.flip = !fsm.flip; layoutFs(); };
$('#fsUndo').onclick = () => $('#undo').click();
$('#fsRedo').onclick = () => $('#redo').click();
$('#fsClear').onclick = () => $('#clear').click();
$('#fsThinner').onclick = () => setWidth(draw.width - 0.5);
$('#fsThicker').onclick = () => setWidth(draw.width + 0.5);
window.addEventListener('resize', layoutFs);
window.addEventListener('popstate', () => closeFs(true));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeFs(); });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) closeFs(); });
new ResizeObserver(resizePad).observe($('#padwrap'));

/* ==================================================================
   2. BILDEIMPORT + BAKGRUNNSFJERNING
================================================================== */
const imp = { work: null, crop: null, region: null, showOrig: false, timer: 0,
              result: null };
const impCanvas = $('#impCanvas');

async function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) { toast('Det var ikke en bildefil'); return; }
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (_) {
    bmp = await new Promise((res, rej) => {
      const im = new Image(); im.onload = () => res(im); im.onerror = rej;
      im.src = URL.createObjectURL(file);
    }).catch(() => null);
  }
  if (!bmp) { toast('Kunne ikke lese bildet'); return; }
  const sw = bmp.width, sh = bmp.height;
  const k = Math.min(1, 2200 / Math.max(sw, sh));
  const c = newCanvas(Math.round(sw * k), Math.round(sh * k));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  imp.work = c; imp.crop = null; imp.showOrig = false;
  $('#impView').textContent = 'Vis original';
  $('#dropzone').hidden = true; $('#impWork').hidden = false;
  setTab('import');
  processImport();
}

// --- hjelpefunksjoner for bakgrunnsestimat
function maxFilter(g, gw, gh, r) {
  const t = new Float32Array(g.length), o = new Float32Array(g.length);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let m = 0; for (let k = Math.max(0, x - r); k <= Math.min(gw - 1, x + r); k++) m = Math.max(m, g[y * gw + k]);
    t[y * gw + x] = m;
  }
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let m = 0; for (let k = Math.max(0, y - r); k <= Math.min(gh - 1, y + r); k++) m = Math.max(m, t[k * gw + x]);
    o[y * gw + x] = m;
  }
  return o;
}
function boxBlur(g, gw, gh, r) {
  const t = new Float32Array(g.length), o = new Float32Array(g.length);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let s = 0, n = 0; for (let k = Math.max(0, x - r); k <= Math.min(gw - 1, x + r); k++) { s += g[y * gw + k]; n++; }
    t[y * gw + x] = s / n;
  }
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let s = 0, n = 0; for (let k = Math.max(0, y - r); k <= Math.min(gh - 1, y + r); k++) { s += t[k * gw + x]; n++; }
    o[y * gw + x] = s / n;
  }
  return o;
}
const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

// Fjern små sammenhengende flekker (papirstøv, skygger) etter terskling
function removeSpecks(alpha, w, h, level) {
  if (level <= 0) return;
  const lab = new Int32Array(w * h), stack = new Int32Array(w * h);
  const sizes = [0]; let n = 0, total = 0;
  const ON = 12;
  for (let i = 0; i < w * h; i++) {
    if (alpha[i] < ON || lab[i]) continue;
    n++; let sz = 0, sp = 0; stack[sp++] = i; lab[i] = n;
    while (sp) {
      const p = stack[--sp]; sz++;
      const x = p % w, y = (p / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (!lab[q] && alpha[q] >= ON) { lab[q] = n; stack[sp++] = q; }
      }
    }
    sizes.push(sz); total += sz;
  }
  const minArea = Math.max(4, level * 0.003 * total);
  for (let i = 0; i < w * h; i++) {
    if (lab[i] && sizes[lab[i]] < minArea) alpha[i] = 0;
  }
}

function processImport() {
  if (!imp.work) return;
  const reg = imp.crop || { x: 0, y: 0, w: imp.work.width, h: imp.work.height };
  imp.region = reg;
  const w = reg.w, h = reg.h;
  const src = imp.work.getContext('2d').getImageData(reg.x, reg.y, w, h);
  const d = src.data;

  if (imp.showOrig) {                       // bare vis originalen i forhåndsvisningen
    impCanvas.width = w; impCanvas.height = h;
    impCanvas.getContext('2d').putImageData(src, 0, 0);
    return;
  }

  const thr = +$('#impThr').value, soft = +$('#impSoft').value, speck = +$('#impSpeck').value;
  const mode = $('#impColor').value;
  $('#impThrVal').textContent = Math.round(thr * 100) + '%';
  $('#impSoftVal').textContent = Math.round(soft * 100) + '%';
  $('#impSpeckVal').textContent = speck;

  const L = new Float32Array(w * h);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) L[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];

  // Estimer papirets lysstyrke (tåler skygger og ujevn belysning)
  const f = Math.max(4, Math.round(Math.max(w, h) / 150));
  const gw = Math.ceil(w / f), gh = Math.ceil(h / f);
  let g = new Float32Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const row = ((y / f) | 0) * gw;
    for (let x = 0; x < w; x++) {
      const gi = row + ((x / f) | 0), v = L[y * w + x];
      if (v > g[gi]) g[gi] = v;
    }
  }
  g = maxFilter(g, gw, gh, 3);
  g = boxBlur(boxBlur(g, gw, gh, 2), gw, gh, 2);

  const out = new Uint8ClampedArray(w * h * 4);
  const alpha = new Uint8ClampedArray(w * h);
  const bgArr = new Float32Array(w * h);
  const inkRGB = mode === 'blue' ? [10, 42, 138] : [17, 17, 17];
  const x0 = new Int32Array(w), x1 = new Int32Array(w), fx = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const gx = clamp((x + 0.5) / f - 0.5, 0, gw - 1);
    x0[x] = Math.floor(gx); x1[x] = Math.min(gw - 1, x0[x] + 1); fx[x] = gx - x0[x];
  }
  for (let y = 0; y < h; y++) {
    const gy = clamp((y + 0.5) / f - 0.5, 0, gh - 1);
    const y0 = Math.floor(gy), y1 = Math.min(gh - 1, y0 + 1), fy = gy - y0;
    for (let x = 0; x < w; x++) {
      const a = g[y0 * gw + x0[x]] * (1 - fx[x]) + g[y0 * gw + x1[x]] * fx[x];
      const b = g[y1 * gw + x0[x]] * (1 - fx[x]) + g[y1 * gw + x1[x]] * fx[x];
      const bg = Math.max(30, a * (1 - fy) + b * fy);
      const i = y * w + x;
      bgArr[i] = bg;
      const ink = 1 - L[i] / bg;
      alpha[i] = Math.round(smooth((ink - thr) / Math.max(0.01, soft)) * 255);
    }
  }
  removeSpecks(alpha, w, h, speck);

  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    if (!alpha[i]) continue;
    if (mode === 'orig') {
      const k = 255 * 0.85 / bgArr[i];                  // farge relativt til papiret
      out[j] = clamp(d[j] * k, 0, 255); out[j + 1] = clamp(d[j + 1] * k, 0, 255); out[j + 2] = clamp(d[j + 2] * k, 0, 255);
    } else { out[j] = inkRGB[0]; out[j + 1] = inkRGB[1]; out[j + 2] = inkRGB[2]; }
    out[j + 3] = alpha[i];
  }
  const res = newCanvas(w, h);
  const rctx = res.getContext('2d', { willReadFrequently: true });
  rctx.putImageData(new ImageData(out, w, h), 0, 0);
  imp.result = res;

  impCanvas.width = w; impCanvas.height = h;
  const pc = impCanvas.getContext('2d');
  pc.clearRect(0, 0, w, h); pc.drawImage(res, 0, 0);

  const trimmed = trimCanvas(res, 40);
  if (state.tab === 'import') setSource(trimmed, 'import');
  if (!trimmed) $('#impHint').textContent = 'Fant ingen signatur. Prøv å senke «styrke», eller velg et annet utsnitt.';
  else $('#impHint').textContent = 'Dra over bildet for å velge bare signaturen (utsnitt).';
}
function scheduleImport() { clearTimeout(imp.timer); imp.timer = setTimeout(processImport, 60); }
['impThr', 'impSoft', 'impSpeck', 'impColor'].forEach(id => $('#' + id).addEventListener('input', scheduleImport));

$('#impView').onclick = () => {
  imp.showOrig = !imp.showOrig;
  $('#impView').textContent = imp.showOrig ? 'Vis resultat' : 'Vis original';
  processImport();
};
$('#impReset').onclick = () => { imp.crop = null; processImport(); };
$('#impRotate').onclick = () => {
  if (!imp.work) return;
  const s = imp.work, c = newCanvas(s.height, s.width);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.translate(c.width, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(s, 0, 0);
  imp.work = c; imp.crop = null; processImport();
};
['fileCam', 'filePick', 'fileAgain'].forEach(id => $('#' + id).addEventListener('change', e => {
  const f = e.target.files[0]; e.target.value = ''; if (f) loadImageFile(f);
}));

// Dra for å velge utsnitt
(() => {
  const view = $('#impview'), box = $('#selBox');
  let start = null;
  view.addEventListener('pointerdown', e => {
    if (!imp.work) return;
    const r = impCanvas.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    view.setPointerCapture(e.pointerId);
    start = { x: e.clientX, y: e.clientY, r };
  });
  view.addEventListener('pointermove', e => {
    if (!start) return;
    const vr = view.getBoundingClientRect(), r = start.r;
    const x = clamp(e.clientX, r.left, r.right), y = clamp(e.clientY, r.top, r.bottom);
    const l = Math.min(start.x, x), t = Math.min(start.y, y);
    box.hidden = false;
    Object.assign(box.style, { left: l - vr.left + 'px', top: t - vr.top + 'px',
      width: Math.abs(x - start.x) + 'px', height: Math.abs(y - start.y) + 'px' });
  });
  const end = e => {
    if (!start) return;
    const r = start.r;
    const x = clamp(e.clientX, r.left, r.right), y = clamp(e.clientY, r.top, r.bottom);
    const sx = imp.region.w / r.width, sy = imp.region.h / r.height;
    const l = (Math.min(start.x, x) - r.left) * sx, t = (Math.min(start.y, y) - r.top) * sy;
    const w = Math.abs(x - start.x) * sx, h = Math.abs(y - start.y) * sy;
    start = null; box.hidden = true;
    if (w > 20 && h > 20) {
      imp.crop = { x: imp.region.x + Math.round(l), y: imp.region.y + Math.round(t),
                   w: Math.round(w), h: Math.round(h) };
      processImport();
    }
  };
  view.addEventListener('pointerup', end);
  view.addEventListener('pointercancel', () => { start = null; box.hidden = true; });
})();

// Dra og slipp + lim inn
const dz = $('#dropzone');
['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => {
  if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); dz.classList.add('drag'); }
}));
['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, () => dz.classList.remove('drag')));
document.addEventListener('drop', e => {
  const f = e.dataTransfer?.files?.[0];
  if (f) { e.preventDefault(); loadImageFile(f); }
});
document.addEventListener('paste', e => {
  const it = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
  if (it) { loadImageFile(it.getAsFile()); }
});

/* ==================================================================
   3. KILDE → EKSPORT
================================================================== */
function setSource(canvas, kind) {
  state.source = canvas; state.sourceKind = kind;
  scheduleExport();
}

let expTimer = 0;
function scheduleExport() { clearTimeout(expTimer); expTimer = setTimeout(renderExport, 70); }

function resample(src, tw, th) {
  let cur = src;
  while (cur.width / 2 > tw && cur.height / 2 > th) {       // trinnvis halvering gir skarpere resultat
    const c = newCanvas(Math.max(1, Math.floor(cur.width / 2)), Math.max(1, Math.floor(cur.height / 2)));
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, c.width, c.height);
    cur = c;
  }
  const out = newCanvas(tw, th);
  const x = out.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, tw, th);
  return out;
}

function exportSettings() {
  const p = $('#preset').value;
  let maxW, maxH;
  if (p === 'orig') { maxW = maxH = null; }
  else if (p === 'custom') { maxW = clamp(+$('#cw').value || 800, 20, 8000); maxH = clamp(+$('#ch').value || 300, 20, 8000); }
  else { [maxW, maxH] = p.split('x').map(Number); }
  return { maxW, maxH, margin: +$('#margin').value, fmt: $('#format').value };
}

async function renderExport() {
  const token = ++state.expToken;
  const src = state.source;
  const has = !!src;
  ['btnShare', 'btnDownload', 'btnCopy', 'btnSave'].forEach(id => $('#' + id).disabled = !has);
  if (!has) {
    state.exp = null;
    $('#previewImg').hidden = true; $('#previewEmpty').hidden = false; $('#meta').innerHTML = '&nbsp;';
    return;
  }
  const s = exportSettings();
  $('#marginVal').textContent = s.margin + '%';
  const m = Math.round(Math.max(src.width, src.height) * s.margin / 100);
  const pw = src.width + 2 * m, ph = src.height + 2 * m;
  const padded = newCanvas(pw, ph);
  const pctx2 = padded.getContext('2d');
  if (s.fmt === 'jpg') { pctx2.fillStyle = '#fff'; pctx2.fillRect(0, 0, pw, ph); }
  pctx2.drawImage(src, m, m);

  let tw = pw, th = ph;
  if (s.maxW) {
    const k = Math.min(s.maxW / pw, s.maxH / ph);
    tw = Math.max(1, Math.round(pw * k)); th = Math.max(1, Math.round(ph * k));
  }
  const out = (tw === pw && th === ph) ? padded : resample(padded, tw, th);
  const mime = s.fmt === 'jpg' ? 'image/jpeg' : 'image/png';
  const blob = await new Promise(r => out.toBlob(r, mime, 0.93));
  if (token !== state.expToken) return;                    // utdatert
  const base = (state.exportName || 'signatur').toLowerCase().replace(/[^a-z0-9æøå]+/gi, '-').replace(/^-|-$/g, '') || 'signatur';
  state.exp = { canvas: out, blob, mime, filename: base + (s.fmt === 'jpg' ? '.jpg' : '.png'), padded };
  const url = URL.createObjectURL(blob);
  const img = $('#previewImg');
  if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
  img.dataset.url = url; img.src = url; img.hidden = false; $('#previewEmpty').hidden = true;
  $('#meta').textContent = `${tw} × ${th} px · ${(blob.size / 1024).toFixed(0)} KB · ${s.fmt.toUpperCase()}`;
}
['preset', 'margin', 'format', 'cw', 'ch'].forEach(id => $('#' + id).addEventListener('input', () => {
  if (id === 'preset') $('#customSize').hidden = $('#preset').value !== 'custom';
  scheduleExport();
}));

$('#btnDownload').onclick = () => {
  if (!state.exp) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(state.exp.blob); a.download = state.exp.filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Lastet ned ' + state.exp.filename);
};

$('#btnShare').onclick = async () => {
  if (!state.exp) return;
  const file = new File([state.exp.blob], state.exp.filename, { type: state.exp.mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Signatur' }); }
    catch (e) { if (e.name !== 'AbortError') toast('Deling feilet: ' + e.message); }
  } else {
    toast('Denne nettleseren kan ikke dele filer. Bruk Last ned i stedet.', 4200);
  }
};

$('#btnCopy').onclick = async () => {
  if (!state.exp) return;
  try {
    const pngPromise = new Promise(r => state.exp.canvas.toBlob(r, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngPromise })]);
    toast('Kopiert – lim inn i Excel, Word eller e-post');
  } catch (e) { toast('Kunne ikke kopiere. Bruk Last ned.'); }
};

(() => {
  const ok = !!(navigator.canShare && (() => { try { return navigator.canShare({ files: [new File(['x'], 'a.png', { type: 'image/png' })] }); } catch (_) { return false; } })());
  const ua = navigator.userAgent;
  let how = 'Quick Share';
  if (/iPhone|iPad|Mac/.test(ua)) how = 'AirDrop';
  $('#shareHint').textContent = ok
    ? `«Del» åpner enhetens delemeny, der du kan velge ${how} for å sende bildet til telefonen din.`
    : 'Deling av filer støttes ikke i denne nettleseren (prøv Chrome/Edge på Windows, Safari på Mac/iPhone). Bruk Last ned i stedet.';
})();

/* ==================================================================
   4. BIBLIOTEK (lagres lokalt i nettleseren)
================================================================== */
const LKEY = 'rk-signaturer-v1';
function loadLib() { try { return JSON.parse(localStorage.getItem(LKEY) || '[]'); } catch (_) { return []; } }
function saveLib(a) {
  try { localStorage.setItem(LKEY, JSON.stringify(a)); return true; }
  catch (_) { toast('Kunne ikke lagre – nettleserens lagringsplass er full'); return false; }
}

function make(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function renderLib() {
  const lib = loadLib();
  $('#libCount').textContent = lib.length;
  $('#libEmpty').hidden = lib.length > 0;
  $('#libGrid').replaceChildren(...lib.map(it => {
    const card = make('div', 'libitem' + (state.libSel === it.id ? ' sel' : ''));
    card.dataset.id = it.id;
    const thumb = make('div', 'libthumb checker'); thumb.dataset.act = 'use';
    const img = make('img'); img.alt = it.name;
    if (String(it.dataUrl).startsWith('data:image/png')) img.src = it.dataUrl;
    thumb.append(img);
    const name = make('div', 'libmeta', it.name); name.title = it.name;
    const btns = make('div', 'libbtns');
    for (const [act, label] of [['use', 'Bruk'], ['rename', 'Navn'], ['del', 'Slett']]) {
      const b = make('button', act === 'del' ? 'del' : '', label); b.type = 'button'; b.dataset.act = act;
      btns.append(b);
    }
    card.append(thumb, name, btns);
    return card;
  }));
}

$('#libGrid').addEventListener('click', e => {
  const btn = e.target.closest('[data-act]'); if (!btn) return;
  const id = btn.closest('.libitem').dataset.id;
  const lib = loadLib(), it = lib.find(x => x.id === id); if (!it) return;
  const act = btn.dataset.act;
  if (act === 'use') {
    const im = new Image();
    im.onload = () => {
      const c = newCanvas(im.naturalWidth, im.naturalHeight);
      c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0);
      state.libSel = id; state.exportName = it.name;
      $('#saveName').value = it.name;
      setSource(c, 'library'); renderLib();
      toast(`«${it.name}» er klar for eksport`);
      if (matchMedia('(max-width:959px)').matches) $('#export').scrollIntoView({ behavior: 'smooth' });
    };
    im.src = it.dataUrl;
  } else if (act === 'rename') {
    const n = prompt('Nytt navn:', it.name);
    if (n && n.trim()) { it.name = n.trim().slice(0, 40); saveLib(lib); renderLib(); }
  } else if (act === 'del') {
    if (confirm(`Slette «${it.name}»?`)) { saveLib(lib.filter(x => x.id !== id)); if (state.libSel === id) state.libSel = null; renderLib(); }
  }
});

$('#btnSave').onclick = () => {
  if (!state.source) return;
  const name = $('#saveName').value.trim() || 'Signatur';
  const lib = loadLib();
  const dataUrl = state.source.toDataURL('image/png');
  const ex = lib.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (ex) { ex.dataUrl = dataUrl; ex.updated = Date.now(); state.libSel = ex.id; }
  else { const id = 'sig' + Date.now().toString(36); lib.push({ id, name, dataUrl, created: Date.now() }); state.libSel = id; }
  state.exportName = name;
  if (saveLib(lib)) { renderLib(); toast(ex ? `«${name}» oppdatert` : `«${name}» lagret i biblioteket`); scheduleExport(); }
};

$('#libBackup').onclick = () => {
  const blob = new Blob([JSON.stringify({ app: 'rk-signatur', version: 1, items: loadLib() })], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'signaturer-sikkerhetskopi.json';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
$('#libRestore').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || !Array.isArray(data.items)) throw 0;
    const lib = loadLib(); let added = 0;
    for (const it of data.items) {
      if (!it.id || !it.name || typeof it.dataUrl !== 'string' || !it.dataUrl.startsWith('data:image/png')) continue;
      if (lib.some(x => x.id === it.id)) continue;
      lib.push({ id: it.id, name: String(it.name).slice(0, 40), dataUrl: it.dataUrl, created: it.created || Date.now() }); added++;
    }
    if (saveLib(lib)) { renderLib(); toast(`${added} signatur(er) gjenopprettet`); }
  } catch (_) { toast('Ugyldig sikkerhetskopi'); }
});

/* ==================================================================
   5. FANER + OPPSTART
================================================================== */
function setTab(t) {
  state.tab = t;
  $$('.tab').forEach(b => { const on = b.dataset.tab === t; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
  ['draw', 'import', 'library'].forEach(n => $('#panel-' + n).hidden = n !== t);
  if (t === 'draw') { setTimeout(resizePad, 0); const c = strokesToCanvas(); if (c) { state.exportName = ''; setSource(c, 'draw'); } }
  if (t === 'import' && imp.result) {
    const tr = trimCanvas(imp.result, 40); if (tr) { state.exportName = ''; setSource(tr, 'import'); }
  }
}
$$('.tab').forEach(b => b.onclick = () => setTab(b.dataset.tab));

// utvalg av tykkelse/etiketter ved start
$('#thickVal').textContent = $('#thick').value;
$('#impThrVal').textContent = Math.round(+$('#impThr').value * 100) + '%';
$('#impSoftVal').textContent = Math.round(+$('#impSoft').value * 100) + '%';
$('#impSpeckVal').textContent = $('#impSpeck').value;
$('#marginVal').textContent = $('#margin').value + '%';
updateDrawButtons();
renderLib();
renderExport();
resizePad();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
