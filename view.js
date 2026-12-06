// view.js — شاشة معاينة السلايدات + خيارات التصدير

export function initPreview(ctx) {
  const { S, $, ar, show, renderCrop, drawSlide, pxSize, layout, globalScale, segBox, collectItems, ensureFonts, keyOf } = ctx;

  const state = {
    idx: 0,
    crop: null,
    cropKey: null,
    thumbs: new Map(),   // key -> canvas
    busy: false,
  };

  function items() { return collectItems(S.pages); }
  function adjOf(key) {
    if (!S.adj[key]) S.adj[key] = { scale: 1, dx: 0, dy: 0 };
    return S.adj[key];
  }
  function clampAdj(a) {
    a.scale = Math.max(0.5, Math.min(1.5, a.scale));
    a.dx = Math.max(-0.45, Math.min(0.45, a.dx));
    a.dy = Math.max(-0.45, Math.min(0.45, a.dy));
    return a;
  }

  /* ---------------- الرسم ---------------- */

  function slideCanvasSize() {
    const { W, H } = pxSize(S.settings.size, 300);
    const cw = 780;
    return { cw, ch: Math.round((H / W) * cw) };
  }

  async function ensureCrop(it) {
    const k = keyOf(it);
    if (state.cropKey === k && state.crop) return state.crop;
    const its = items();
    const { W, H } = pxSize(S.settings.size, 300);
    const L = layout(W, H, S.settings);
    const K = globalScale(its, L.w);
    state.crop = await renderCrop(S.pdf, it, Math.min(4, Math.max(1.2, K * 1.2)));
    state.cropKey = k;
    state.wantW = (segBox(it).x1 - segBox(it).x0) * K;
    return state.crop;
  }

  async function drawMain() {
    const its = items();
    if (!its.length) return;
    state.idx = Math.max(0, Math.min(its.length - 1, state.idx));
    const it = its[state.idx];
    const { cw, ch } = slideCanvasSize();
    const canvas = $('pvCanvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx2 = canvas.getContext('2d');
    const crop = await ensureCrop(it);
    const kk = cw / 780;
    drawSlide(ctx2, cw, ch, S.settings, crop, {
      index: state.idx + 1,
      total: its.length,
      wantW: (state.wantW || 0) * kk,
      adj: adjOf(keyOf(it)),
    });
    $('pvLabel').textContent = `سلايد ${ar(state.idx + 1)} من ${ar(its.length)}`;
    $('setScale').value = Math.round(adjOf(keyOf(it)).scale * 100);
    $('lblScale').textContent = ar(Math.round(adjOf(keyOf(it)).scale * 100)) + '٪';
    $('pvPick').classList.toggle('on', S.pick.has(keyOf(it)));
    markThumbs();
  }

  async function redrawCheap() {
    // يرسم من غير ما يعيد تقطيع الصفحة (بعد سحب أو تغيير حجم)
    const its = items();
    if (!its.length || !state.crop) return;
    const it = its[state.idx];
    const { cw, ch } = slideCanvasSize();
    const ctx2 = $('pvCanvas').getContext('2d');
    const kk = cw / 780;
    drawSlide(ctx2, cw, ch, S.settings, state.crop, {
      index: state.idx + 1,
      total: its.length,
      wantW: (state.wantW || 0) * kk,
      adj: adjOf(keyOf(it)),
    });
  }

  /* ---------------- المصغرات ---------------- */

  async function buildThumbs() {
    if (state.busy) return;
    state.busy = true;
    const its = items();
    const strip = $('pvStrip');
    strip.innerHTML = '';
    const { W, H } = pxSize(S.settings.size, 300);
    const L = layout(W, H, S.settings);
    const K = globalScale(its, L.w);
    const tw = 132;
    const th = Math.round((H / W) * tw);

    for (let i = 0; i < its.length; i++) {
      const it = its[i];
      const k = keyOf(it);
      const btn = document.createElement('button');
      btn.className = 'thumb' + (S.pick.has(k) ? ' picked' : '');
      btn.dataset.i = i;
      const cv = document.createElement('canvas');
      cv.width = tw;
      cv.height = th;
      btn.appendChild(cv);
      const num = document.createElement('span');
      num.className = 'thumb-num';
      num.textContent = ar(i + 1);
      btn.appendChild(num);
      btn.addEventListener('click', () => { state.idx = i; drawMain(); });
      strip.appendChild(btn);

      // مصغرة مؤجلة عشان الشاشة تفضل مستجيبة
      setTimeout(async () => {
        try {
          const crop = await renderCrop(S.pdf, it, Math.min(2, Math.max(0.8, K * 0.6)));
          const c = cv.getContext('2d');
          drawSlide(c, tw, th, S.settings, crop, {
            index: i + 1, total: its.length,
            wantW: (segBox(it).x1 - segBox(it).x0) * K * (tw / W),
            adj: adjOf(k),
          });
        } catch (e) { /* ignore */ }
      }, i * 60);
    }
    state.busy = false;
    markThumbs();
  }

  function markThumbs() {
    const its = items();
    $('pvStrip').querySelectorAll('.thumb').forEach((b) => {
      const i = +b.dataset.i;
      const it = its[i];
      if (!it) return;
      b.classList.toggle('cur', i === state.idx);
      b.classList.toggle('picked', S.pick.has(keyOf(it)));
    });
  }

  async function refreshThumb() {
    const its = items();
    const it = its[state.idx];
    if (!it) return;
    const btn = $('pvStrip').querySelector(`.thumb[data-i="${state.idx}"]`);
    if (!btn) return;
    const cv = btn.querySelector('canvas');
    const crop = state.crop;
    if (!crop) return;
    const { W, H } = pxSize(S.settings.size, 300);
    const L = layout(W, H, S.settings);
    const K = globalScale(its, L.w);
    drawSlide(cv.getContext('2d'), cv.width, cv.height, S.settings, crop, {
      index: state.idx + 1, total: its.length,
      wantW: (segBox(it).x1 - segBox(it).x0) * K * (cv.width / W),
      adj: adjOf(keyOf(it)),
    });
  }

  /* ---------------- الدخول للشاشة ---------------- */

  async function open() {
    if (!items().length) { alert('لسه مفيش أسئلة محددة.'); return; }
    state.idx = 0;
    state.crop = null;
    state.cropKey = null;
    show('preview');
    await ensureFonts();
    await drawMain();
    buildThumbs();
    updatePicked();
  }

  function updatePicked() {
    const its = items();
    const n = S.pick.size;
    $('pvCount').textContent = ar(n ? n : its.length);
    $('pvScope').textContent = n ? 'مختار' : 'الكل';
  }

  /* ---------------- السحب والتكبير ---------------- */

  function wireDrag() {
    const canvas = $('pvCanvas');
    let dragging = false;
    let startX = 0, startY = 0, base = null;

    canvas.addEventListener('pointerdown', (e) => {
      const its = items();
      if (!its.length) return;
      const it = its[state.idx];
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      base = { ...adjOf(keyOf(it)) };
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const its = items();
      const it = its[state.idx];
      const r = canvas.getBoundingClientRect();
      const { W, H } = pxSize(S.settings.size, 300);
      const L = layout(W, H, S.settings);
      const zoneH = L.h - Math.max(0.15, S.settings.writing / 100) * L.h;
      const a = adjOf(keyOf(it));
      a.dx = base.dx + ((e.clientX - startX) / r.width) * (W / L.w);
      a.dy = base.dy + ((e.clientY - startY) / r.height) * (H / zoneH);
      clampAdj(a);
      redrawCheap();
      e.preventDefault();
    });

    const end = () => {
      if (!dragging) return;
      dragging = false;
      refreshThumb();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  /* ---------------- خيارات التصدير ---------------- */

  function wireExportOptions() {
    document.querySelectorAll('[data-fmt]').forEach((b) => {
      b.addEventListener('click', () => {
        S.format = b.dataset.fmt;
        document.querySelectorAll('[data-fmt]').forEach((x) => x.classList.toggle('on', x === b));
        updateScopeLine();
      });
    });
    document.querySelectorAll('[data-scope]').forEach((b) => {
      b.addEventListener('click', () => {
        S.scope.mode = b.dataset.scope;
        document.querySelectorAll('[data-scope]').forEach((x) => x.classList.toggle('on', x === b));
        $('rangeWrap').hidden = S.scope.mode !== 'range';
        if (S.scope.mode === 'range') {
          const n = items().length;
          $('rangeFrom').max = n;
          $('rangeTo').max = n;
          if (+$('rangeTo').value > n) $('rangeTo').value = n;
        }
        updateScopeLine();
      });
    });
    $('rangeFrom').addEventListener('input', () => { S.scope.from = +$('rangeFrom').value || 1; updateScopeLine(); });
    $('rangeTo').addEventListener('input', () => { S.scope.to = +$('rangeTo').value || items().length; updateScopeLine(); });
    updateScopeLine();
  }

  function updateScopeLine() {
    const its = items();
    let n = its.length;
    const rf = $('rangeFrom'), rt = $('rangeTo');
    if (rf && rt) {
      rf.max = its.length;
      rt.max = its.length;
      if (!+rt.value || +rt.value > its.length) rt.value = its.length;
      if (!+rf.value || +rf.value < 1) rf.value = 1;
    }
    if (S.scope.mode === 'range') {
      const a = Math.max(1, Math.min(+$('rangeFrom').value || 1, +$('rangeTo').value || n));
      const b = Math.min(its.length, Math.max(+$('rangeFrom').value || 1, +$('rangeTo').value || n));
      n = Math.max(0, b - a + 1);
    } else if (S.scope.mode === 'pick') {
      n = its.filter((it) => S.pick.has(keyOf(it))).length;
    }
    const fmt = S.format === 'img' ? 'صور' : S.format === 'pdf' ? 'PDF' : 'PDF + صور';
    $('scopeLine').textContent = `${ar(n)} سلايد · ${fmt}`;
    const b = $('btnExport');
    if (b) b.disabled = n === 0;
  }

  /* ---------------- الربط ---------------- */

  function wire() {
    $('pvPrev').addEventListener('click', () => { state.idx--; drawMain(); });
    $('pvNext').addEventListener('click', () => { state.idx++; drawMain(); });

    $('setScale').addEventListener('input', () => {
      const its = items();
      if (!its.length) return;
      const a = adjOf(keyOf(its[state.idx]));
      a.scale = (+$('setScale').value) / 100;
      $('lblScale').textContent = ar($('setScale').value) + '٪';
      redrawCheap();
    });
    $('setScale').addEventListener('change', refreshThumb);

    $('pvReset').addEventListener('click', () => {
      const its = items();
      if (!its.length) return;
      S.adj[keyOf(its[state.idx])] = { scale: 1, dx: 0, dy: 0 };
      drawMain();
      refreshThumb();
    });

    $('pvAll').addEventListener('click', () => {
      const its = items();
      if (!its.length) return;
      const cur = { ...adjOf(keyOf(its[state.idx])) };
      its.forEach((it) => { S.adj[keyOf(it)] = { ...cur }; });
      buildThumbs();
      refreshThumb();
    });

    $('pvPick').addEventListener('click', () => {
      const its = items();
      if (!its.length) return;
      const k = keyOf(its[state.idx]);
      if (S.pick.has(k)) S.pick.delete(k); else S.pick.add(k);
      if (S.pick.size) { S.scope.mode = 'pick'; document.querySelectorAll('[data-scope]').forEach((x) => x.classList.toggle('on', x.dataset.scope === 'pick')); $('rangeWrap').hidden = true; }
      else { S.scope.mode = 'all'; document.querySelectorAll('[data-scope]').forEach((x) => x.classList.toggle('on', x.dataset.scope === 'all')); }
      $('pvPick').classList.toggle('on', S.pick.has(k));
      markThumbs();
      updatePicked();
      updateScopeLine();
    });

    $('pvToExport').addEventListener('click', async () => {
      show('frame');
      if (ctx.updatePreview) { try { await ctx.updatePreview(); } catch (e) { /* ignore */ } }
    });
    $('pvToFrame').addEventListener('click', open);

    wireDrag();
    wireExportOptions();
  }

  wire();

  return { open, refresh: () => { state.crop = null; state.cropKey = null; buildThumbs(); }, updateScopeLine };
}
