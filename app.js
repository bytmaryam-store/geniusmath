// app.js — واجهة «سلايدات الأسئلة»

import * as pdfjsLib from './pdf.min.mjs';
import { analyzePage } from './detect.js';
import { drawSlide, pxSize, layout, DEFAULTS, ensureFonts } from './slide.js';
import { buildSlides, makePdf, makeZipFile, collectItems, globalScale, renderCrop, segBox } from './export.js';
import { initPreview } from './view.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', import.meta.url).href;

const $ = (id) => document.getElementById(id);
const ar = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);

const S = {
  pdf: null,
  pages: [],
  cur: 0,
  sel: null,
  splitMode: false,
  screen: 'home',
  fileName: 'slides',
  settings: loadSettings(),
  previewCrop: null,
  lastPdf: null,
  lastZip: null,
  adj: {},
  pick: new Set(),
  scope: { mode: 'all', from: 1, to: 1 },
  format: 'both',
};

function loadSettings() {
  try {
    const raw = localStorage.getItem('qs-settings-v1');
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch (e) { /* ignore */ }
  return { ...DEFAULTS };
}
function saveSettings() {
  try { localStorage.setItem('qs-settings-v1', JSON.stringify(S.settings)); } catch (e) { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* التنقل بين الشاشات                                                  */
/* ------------------------------------------------------------------ */

const TITLES = { home: 'GeniusMath', adjust: 'اقتراح الحدود', frame: 'شكل الشريحة', preview: 'معاينة السلايدات', export: 'التصدير' };

function show(name) {
  S.screen = name;
  document.querySelectorAll('.screen').forEach((el) => el.classList.remove('on'));
  $('scr-' + name).classList.add('on');
  $('btnBack').hidden = name === 'home' || name === 'export';
  $('barTitle').textContent = TITLES[name] || 'سلايدات الأسئلة';
  window.scrollTo(0, 0);
}

/* ------------------------------------------------------------------ */
/* فتح الملف وتحليله                                                  */
/* ------------------------------------------------------------------ */

async function renderPageCanvas(page, scale) {
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return { canvas, ctx, vp };
}

async function openFile(file) {
  if (!file) return;
  S.fileName = (file.name || 'slides').replace(/\.pdf$/i, '') || 'slides';
  const buf = await file.arrayBuffer();
  const task = pdfjsLib.getDocument({ data: new Uint8Array(buf), useSystemFonts: true, isEvalSupported: false });
  S.pdf = await task.promise;
  S.pages = [];
  S.cur = 0;
  S.sel = null;
  S.previewCrop = null;

  show('adjust');
  setBusy(true, 0, S.pdf.numPages);

  for (let i = 1; i <= S.pdf.numPages; i++) {
    const page = await S.pdf.getPage(i);
    let res;
    try {
      res = await analyzePage(page, pdfjsLib, renderPageCanvas);
    } catch (e) {
      const vp = page.getViewport({ scale: 1 });
      res = { W: vp.width, H: vp.height, x0: 0, x1: vp.width, segments: [], source: 'none', flagged: true };
    }
    try { page.cleanup(); } catch (e) { /* ignore */ }

    const segs = res.segments.map((s, idx) => ({ ...s, id: `p${i}s${idx}` }));
    S.pages.push({
      num: i,
      W: res.W,
      H: res.H,
      x0: res.x0,
      x1: res.x1,
      segments: segs,
      source: res.source,
      flagged: res.flagged,
      debug: res.debug || null,
      excluded: false,
    });

    setBusy(true, i, S.pdf.numPages);
    if (i === 1) {
      await showPage(0);
      setBusy(false);
    }
    if (i % 3 === 0) await new Promise((r) => setTimeout(r, 0));
  }

  setBusy(false);
  S.adj = {};
  S.pick.clear();
  S.scope = { mode: 'all', from: 1, to: 99 };
  if (S.format === undefined) S.format = 'both';
  buildStrip();
  updateCount();
  await showPage(0);
}

function setBusy(on, done, total) {
  const b = $('busy');
  if (!on) { b.hidden = true; return; }
  b.hidden = false;
  b.querySelector('.spinner').title = total ? `${done}/${total}` : '';
}

/* ------------------------------------------------------------------ */
/* عرض الصفحة والمقاطع                                                */
/* ------------------------------------------------------------------ */

let pageRenderToken = 0;
let renderTask = null;

async function showPage(i) {
  if (!S.pages.length) return;
  i = Math.max(0, Math.min(S.pages.length - 1, i));
  S.cur = i;
  S.sel = null;
  S.splitMode = false;
  $('overlay').classList.remove('split-mode');

  const p = S.pages[i];
  const page = await S.pdf.getPage(i + 1);
  const token = ++pageRenderToken;
  if (renderTask) { try { renderTask.cancel(); } catch (e) { /* ignore */ } renderTask = null; }

  const stageW = $('stage').clientWidth || 360;
  const vp1 = page.getViewport({ scale: 1 });
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const scale = Math.min(3, (stageW * dpr) / vp1.width);
  const vp = page.getViewport({ scale });

  const canvas = $('pageCanvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({ canvasContext: ctx, viewport: vp });
  renderTask = task;
  try {
    await task.promise;
  } catch (e) {
    if (token !== pageRenderToken) return; // اتلغت عشان اتنقل لصفحة تانية
    throw e;
  }
  if (token !== pageRenderToken) return;

  $('pgNow').textContent = ar(i + 1);
  $('pgTotal').textContent = ar(S.pages.length);
  renderOverlay();
  renderHint();
  markStrip();
}

function kFactor() {
  const c = $('pageCanvas');
  const p = S.pages[S.cur];
  return (c.clientWidth || 1) / p.W;
}

function renderOverlay() {
  const p = S.pages[S.cur];
  const ov = $('overlay');
  ov.innerHTML = '';
  const k = kFactor();

  p.segments.forEach((seg, idx) => {
    const el = document.createElement('div');
    el.className = 'seg' + (seg.type === 'h' ? ' head' : '') + (seg.inc ? '' : ' off') + (S.sel === seg.id ? ' sel' : '');
    el.dataset.id = seg.id;
    el.style.top = `${seg.y0 * k}px`;
    el.style.height = `${Math.max(6, (seg.y1 - seg.y0) * k)}px`;

    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.textContent = seg.type === 'h' ? 'عنوان' : ar(idx + 1);
    el.appendChild(tag);

    const ht = document.createElement('div');
    ht.className = 'h h-top';
    const hb = document.createElement('div');
    hb.className = 'h h-bot';
    el.appendChild(ht);
    el.appendChild(hb);

    bindHandle(ht, seg, 'top');
    bindHandle(hb, seg, 'bot');

    el.addEventListener('click', (ev) => {
      if (S.splitMode) return;
      if (ev.target.classList.contains('h')) return;
      S.sel = seg.id;
      renderOverlay();
      renderSelBar();
    });

    ov.appendChild(el);
  });

  renderSelBar();
}

function positionSegs() {
  const p = S.pages[S.cur];
  const k = kFactor();
  $('overlay').querySelectorAll('.seg').forEach((el) => {
    const seg = p.segments.find((s) => s.id === el.dataset.id);
    if (!seg) return;
    el.style.top = `${seg.y0 * k}px`;
    el.style.height = `${Math.max(6, (seg.y1 - seg.y0) * k)}px`;
  });
}

function bindHandle(el, seg, which) {
  el.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    el.setPointerCapture(ev.pointerId);
    const startY = ev.clientY;
    const startVal = which === 'top' ? seg.y0 : seg.y1;
    const k = kFactor();
    const p = S.pages[S.cur];
    const idx = p.segments.indexOf(seg);
    const minGap = 5;

    const move = (e) => {
      e.preventDefault();
      let v = startVal + (e.clientY - startY) / k;
      if (which === 'top') {
        const prev = p.segments[idx - 1];
        v = Math.max(prev ? prev.y1 + minGap : 0, Math.min(seg.y1 - minGap, v));
        seg.y0 = v;
      } else {
        const next = p.segments[idx + 1];
        v = Math.min(next ? next.y0 - minGap : p.H, Math.max(seg.y0 + minGap, v));
        seg.y1 = v;
      }
      positionSegs();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      S.previewCrop = null;
      renderHint();
      updateCount();
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
  });
}

function renderHint() {
  const p = S.pages[S.cur];
  const h = $('pageHint');
  const q = p.segments.filter((s) => s.type === 'q').length;
  const hd = p.segments.filter((s) => s.type === 'h').length;
  if (p.excluded) {
    h.className = 'hint warn';
    h.textContent = 'الصفحة مستبعدة، مش هتطلع سلايدات. دوس «رجّع الصفحة» لو عايز ترجعها.';
  } else if (p.flagged) {
    h.className = 'hint warn';
    h.textContent = 'الصفحة دي شكلها شرح مش أسئلة. استبعدها من الزرار اللي تحت لو مش عايزها.';
  } else if (S.splitMode) {
    h.className = 'hint warn';
    h.textContent = 'دوس على المكان اللي عايز تقسم عنده.';
  } else {
    h.className = 'hint';
    const bits = [`${ar(q)} سؤال`];
    if (hd) bits.push(`${ar(hd)} عنوان`);
    if (p.source === 'ink') bits.push('الحدود متحسّبة من شكل الصفحة');
    h.textContent = bits.join(' · ') + ' — اسحب الشريط دهبي فوق أو تحت عشان تظبط الحد.';
  }
  $('btnExcludePage').textContent = p.excluded ? 'رجّع الصفحة' : 'استبعاد الصفحة';
  $('btnExcludePage').classList.toggle('on', p.excluded);
}

function renderSelBar() {
  const bar = $('selBar');
  const seg = S.pages[S.cur]?.segments.find((s) => s.id === S.sel);
  if (!seg) { bar.hidden = true; return; }
  bar.hidden = false;
  $('btnToggleInc').textContent = seg.inc ? 'استبعد السؤال' : 'رجّع السؤال';
}

function buildStrip() {
  const strip = $('strip');
  strip.innerHTML = '';
  S.pages.forEach((p, i) => {
    const b = document.createElement('button');
    b.textContent = ar(i + 1);
    b.dataset.i = i;
    if (p.excluded) b.classList.add('off');
    else if (p.flagged) b.classList.add('flag');
    if (i === S.cur) b.classList.add('cur');
    b.addEventListener('click', () => showPage(i));
    strip.appendChild(b);
  });
}

function markStrip() {
  $('strip').querySelectorAll('button').forEach((b) => {
    const i = +b.dataset.i;
    const p = S.pages[i];
    b.classList.toggle('cur', i === S.cur);
    b.classList.toggle('off', p.excluded);
    b.classList.toggle('flag', !p.excluded && p.flagged);
  });
}

function updateCount() {
  const n = collectItems(S.pages).length;
  $('qCount').textContent = ar(n);
  $('qCount2').textContent = ar(n);
}

/* ------------------------------------------------------------------ */
/* تعديل المقاطع                                                      */
/* ------------------------------------------------------------------ */

function selectedSeg() {
  return S.pages[S.cur]?.segments.find((s) => s.id === S.sel) || null;
}

function splitSelected(y) {
  const seg = selectedSeg();
  if (!seg) return;
  const p = S.pages[S.cur];
  const idx = p.segments.indexOf(seg);
  const mid = Math.max(seg.y0 + 4, Math.min(seg.y1 - 4, y));
  const a = { ...seg, y1: mid, id: seg.id };
  const b = { ...seg, y0: mid, id: `${seg.id}b${Date.now() % 1000}` };
  p.segments.splice(idx, 1, a, b);
  S.sel = b.id;
  S.previewCrop = null;
  renderOverlay();
  renderHint();
  updateCount();
}

function mergeWith(dir) {
  const seg = selectedSeg();
  if (!seg) return;
  const p = S.pages[S.cur];
  const idx = p.segments.indexOf(seg);
  const other = dir > 0 ? p.segments[idx + 1] : p.segments[idx - 1];
  if (!other) return;
  seg.y0 = Math.min(seg.y0, other.y0);
  seg.y1 = Math.max(seg.y1, other.y1);
  seg.type = seg.type === 'q' || other.type === 'q' ? 'q' : 'h';
  seg.inc = seg.type === 'q' ? true : seg.inc;
  p.segments.splice(p.segments.indexOf(other), 1);
  S.previewCrop = null;
  renderOverlay();
  renderHint();
  updateCount();
}

function deleteSelected() {
  const seg = selectedSeg();
  if (!seg) return;
  const p = S.pages[S.cur];
  p.segments = p.segments.filter((s) => s !== seg);
  S.sel = null;
  S.previewCrop = null;
  renderOverlay();
  renderHint();
  updateCount();
}

function toggleSelected() {
  const seg = selectedSeg();
  if (!seg) return;
  seg.inc = !seg.inc;
  renderOverlay();
  updateCount();
}

/* ------------------------------------------------------------------ */
/* معاينة الشكل                                                       */
/* ------------------------------------------------------------------ */

function keyOf(it) { return it.pi + ':' + it.seg.id; }

function allItems() { return collectItems(S.pages); }

function chosenItems() {
  const all = allItems();
  const sc = S.scope || { mode: 'all' };
  if (sc.mode === 'range') {
    const a = Math.max(1, Math.min(sc.from || 1, sc.to || all.length));
    const b = Math.min(all.length, Math.max(sc.from || 1, sc.to || all.length));
    return all.slice(a - 1, b);
  }
  if (sc.mode === 'pick') return all.filter((it) => S.pick.has(keyOf(it)));
  return all;
}

async function cropForPreview() {
  if (S.previewCrop) return S.previewCrop;
  const items = collectItems(S.pages);
  if (!items.length) return null;
  const s = S.settings;
  const { W, H } = pxSize(s.size, 300);
  const L = layout(W, H, s);
  const K = globalScale(items, L.w);
  const it = items[0];
  const b = segBox(it);
  const crop = await renderCrop(S.pdf, it, Math.min(4, Math.max(1.2, K * 1.2)));
  S.previewCrop = { crop, wantW: (b.x1 - b.x0) * K };
  return S.previewCrop;
}

async function updatePreview() {
  await ensureFonts();
  const s = S.settings;
  const { W, H } = pxSize(s.size, 300);
  const cw = 900;
  const ch = Math.round((H / W) * cw);
  const canvas = $('preview');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  const pc = await cropForPreview();
  const kk = cw / 900;
  const first = allItems()[0];
  drawSlide(ctx, cw, ch, s, pc ? pc.crop : null, {
    index: 1,
    total: Math.max(1, allItems().length),
    wantW: pc ? pc.wantW * kk : 0,
    adj: first ? S.adj[keyOf(first)] : null,
  });
}

/* ------------------------------------------------------------------ */
/* التصدير                                                            */
/* ------------------------------------------------------------------ */

async function runExport() {
  const items = chosenItems();
  if (!items.length) {
    alert('مفيش أسئلة محددة. ارجع وحدد الأسئلة اللي عايزها.');
    show('frame');
    return;
  }
  show('export');
  $('expDone').hidden = true;
  $('expTitle').textContent = 'بجهّز السلايدات';
  $('expProgress').style.width = '0%';
  $('expStatus').textContent = 'ببدأ…';

  await ensureFonts();

  try {
    const { slides } = await buildSlides({
      pdf: S.pdf,
      pages: S.pages,
      items,
      adj: S.adj,
      settings: S.settings,
      dpi: 200,
      onProgress: (i, n) => {
        $('expProgress').style.width = `${Math.round((i / n) * 92)}%`;
        $('expStatus').textContent = `بجهّز الشريحة ${ar(i)} من ${ar(n)}`;
      },
    });

    const fmt = S.format || 'both';
    $('expStatus').textContent = 'بجمّع الملفات…';
    const baseName = S.fileName.replace(/[^\w\u0621-\u064A\-]+/g, '-').slice(0, 40) || 'slides';
    const pdfBlob = (fmt === 'pdf' || fmt === 'both') ? await makePdf(slides, S.settings.size) : null;
    const zipBlob = (fmt === 'img' || fmt === 'both') ? await makeZipFile(slides, baseName) : null;

    S.lastPdf = pdfBlob;
    S.lastZip = zipBlob;

    const dlPdf = $('dlPdf');
    const dlZip = $('dlZip');
    if (pdfBlob) {
      dlPdf.href = URL.createObjectURL(pdfBlob);
      dlPdf.download = `${S.fileName || 'slides'}.pdf`;
      dlPdf.hidden = false;
    } else { dlPdf.hidden = true; }
    if (zipBlob) {
      dlZip.href = URL.createObjectURL(zipBlob);
      dlZip.download = `${S.fileName || 'slides'}-images.zip`;
      dlZip.hidden = false;
    } else { dlZip.hidden = true; }

    const mb = (b) => (b / 1048576).toFixed(1);
    const bits = [];
    if (pdfBlob) bits.push(`PDF ${mb(pdfBlob.size)} ميجا`);
    if (zipBlob) bits.push(`صور ${mb(zipBlob.size)} ميجا`);
    $('expSummary').textContent = `${ar(slides.length)} سلايد جاهزة`;
    $('expFiles').textContent = bits.join(' · ');

    $('expProgress').style.width = '100%';
    $('expStatus').textContent = 'خلص.';
    $('expTitle').textContent = 'السلايدات جاهزة';

    // معاينة أول سلايد
    const bmp = await createImageBitmap(slides[0].png);
    const pv = $('expPreview');
    pv.width = bmp.width;
    pv.height = bmp.height;
    pv.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close && bmp.close();

    $('expDone').hidden = false;
  } catch (e) {
    console.error(e);
    $('expStatus').textContent = 'حصلت مشكلة أثناء التصدير: ' + (e && e.message ? e.message : '');
  }
}

/* ------------------------------------------------------------------ */
/* ربط الأزرار                                                        */
/* ------------------------------------------------------------------ */

function wire() {
  $('fileInput').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) openFile(f);
  });

  $('btnHome').addEventListener('click', () => {
    if (S.screen === 'home') return;
    if (S.screen === 'export' || S.screen === 'frame') { show('adjust'); return; }
    show('home');
  });

  $('btnBack').addEventListener('click', () => {
    if (S.screen === 'adjust') show('home');
    else if (S.screen === 'frame') show('adjust');
    else if (S.screen === 'preview') show('frame');
  });

  $('pgPrev').addEventListener('click', () => showPage(S.cur - 1));
  $('pgNext').addEventListener('click', () => showPage(S.cur + 1));

  $('btnExcludePage').addEventListener('click', () => {
    const p = S.pages[S.cur];
    p.excluded = !p.excluded;
    renderHint();
    markStrip();
    updateCount();
    S.previewCrop = null;
  });

  $('btnRedetect').addEventListener('click', async () => {
    const p = S.pages[S.cur];
    setBusy(true, 1, 1);
    const page = await S.pdf.getPage(p.num);
    const res = await analyzePage(page, pdfjsLib, renderPageCanvas, { forceInk: p.source === 'text' });
    try { page.cleanup(); } catch (e) { /* ignore */ }
    p.segments = res.segments.map((s, idx) => ({ ...s, id: `p${p.num}s${idx}r${Date.now() % 1000}` }));
    p.x0 = res.x0; p.x1 = res.x1; p.source = res.source; p.flagged = res.flagged;
    S.sel = null;
    S.previewCrop = null;
    setBusy(false);
    renderOverlay();
    renderHint();
    updateCount();
  });

  $('btnSplit').addEventListener('click', () => {
    if (!selectedSeg()) return;
    S.splitMode = true;
    $('overlay').classList.add('split-mode');
    renderHint();
  });

  $('btnMergePrev').addEventListener('click', () => mergeWith(-1));
  $('btnMergeNext').addEventListener('click', () => mergeWith(1));
  $('btnToggleInc').addEventListener('click', toggleSelected);
  $('btnDelete').addEventListener('click', deleteSelected);

  $('overlay').addEventListener('click', (ev) => {
    if (!S.splitMode) return;
    const rect = $('stage').getBoundingClientRect();
    const yPx = ev.clientY - rect.top;
    const y = yPx / kFactor();
    splitSelected(y);
    S.splitMode = false;
    $('overlay').classList.remove('split-mode');
    renderHint();
  });

  $('btnToFrame').addEventListener('click', async () => {
    if (!collectItems(S.pages).length) {
      alert('لسه مفيش أسئلة محددة.');
      return;
    }
    show('frame');
    syncForm();
    await updatePreview();
  });

  $('btnExport').addEventListener('click', runExport);

  $('btnNewFile').addEventListener('click', () => {
    S.pdf = null; S.pages = []; S.previewCrop = null;
    $('fileInput').value = '';
    show('home');
  });

  // إعدادات الشكل
  const bindField = (id, key, transform) => {
    const el = $(id);
    el.addEventListener('input', () => {
      S.settings[key] = transform ? transform(el) : el.value;
      saveSettings();
      updatePreview();
    });
    el.addEventListener('change', () => {
      S.settings[key] = transform ? transform(el) : el.value;
      saveSettings();
      updatePreview();
    });
  };

  bindField('setSize', 'size');
  bindField('setHeadR', 'headR');
  bindField('setHeadL', 'headL');
  bindField('setFootName', 'footName');
  bindField('setFootPhone', 'footPhone');
  bindField('setWrite', 'writing', (el) => +el.value);
  bindField('setMargin', 'marginMm', (el) => +el.value);
  bindField('setRules', 'rules', (el) => el.checked);
  bindField('setPageNo', 'pageNo', (el) => el.checked);

  $('setWrite').addEventListener('input', () => { $('lblWrite').textContent = ar($('setWrite').value) + '٪'; });
  $('setMargin').addEventListener('input', () => { $('lblMargin').textContent = ar($('setMargin').value); });

  let rt = null;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      if (S.screen === 'adjust' && S.pages.length) showPage(S.cur);
    }, 220);
  });
}

function syncForm() {
  const s = S.settings;
  $('setSize').value = s.size;
  $('setWrite').value = s.writing;
  $('setMargin').value = s.marginMm;
  $('setHeadR').value = s.headR;
  $('setHeadL').value = s.headL;
  $('setFootName').value = s.footName;
  $('setFootPhone').value = s.footPhone;
  $('setRules').checked = !!s.rules;
  $('setPageNo').checked = !!s.pageNo;
  $('lblWrite').textContent = ar(s.writing) + '٪';
  $('lblMargin').textContent = ar(s.marginMm);
}

wire();
const previewView = initPreview({
  S, $, ar, show, renderCrop, drawSlide, pxSize, layout, globalScale, segBox, collectItems, ensureFonts, keyOf,
  updatePreview: () => updatePreview(),
});
show('home');
ensureFonts();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* ignore */ });
  });
}
