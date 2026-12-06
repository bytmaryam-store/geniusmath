// export.js — يبني السلايدات ويصدّرها PDF + صور.

import { drawSlide, pxSize, ptSize, layout } from './slide.js';
import { makeZip } from './zip.js';

export function collectItems(pages) {
  const items = [];
  pages.forEach((p, pi) => {
    if (p.excluded) return;
    (p.segments || []).forEach((s) => {
      if (s.inc) items.push({ pi, seg: s, page: p });
    });
  });
  return items;
}

export function segBox(it) {
  const s = it.seg, p = it.page;
  const x0 = Number.isFinite(s.x0) ? s.x0 : p.x0;
  const x1 = Number.isFinite(s.x1) ? s.x1 : p.x1;
  return { x0, x1: Math.max(x0 + 4, x1), y0: s.y0, y1: Math.max(s.y0 + 4, s.y1) };
}

/** مقياس واحد لكل السلايدات: أوسع سؤال هو اللي بيحدد الحجم. */
export function globalScale(items, contentW) {
  let maxW = 1;
  for (const it of items) {
    const b = segBox(it);
    maxW = Math.max(maxW, b.x1 - b.x0);
  }
  return Math.max(1, Math.min(12, contentW / maxW));
}

/** يرقّع سؤال واحد من الصفحة بدقة عالية، من غير ما يرسم الصفحة كلها. */
export async function renderCrop(pdf, it, scale) {
  const b = segBox(it);
  const page = await pdf.getPage(it.pi + 1);
  const vp = page.getViewport({ scale });
  const w = Math.max(1, Math.ceil((b.x1 - b.x0) * scale));
  const h = Math.max(1, Math.ceil((b.y1 - b.y0) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  await page.render({
    canvasContext: ctx,
    viewport: vp,
    transform: [1, 0, 0, 1, -b.x0 * scale, -b.y0 * scale],
  }).promise;
  try { page.cleanup(); } catch (e) { /* ignore */ }
  return canvas;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/**
 * يبني كل سلايدة كـ PNG و JPEG.
 */
export async function buildSlides({ pdf, pages, settings, dpi = 200, onProgress, items: givenItems, adj }) {
  const { W, H } = pxSize(settings.size, dpi);
  const L = layout(W, H, settings);
  const items = givenItems || collectItems(pages);
  const K = globalScale(items, L.w);
  const out = [];

  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    const b = segBox(it);
    let rs = Math.max(1, Math.min(8, K * 1.25));
    const area = (b.x1 - b.x0) * (b.y1 - b.y0) * rs * rs;
    if (area > 12e6) rs *= Math.sqrt(12e6 / area);
    const crop = await renderCrop(pdf, it, rs);

    const slide = document.createElement('canvas');
    slide.width = W;
    slide.height = H;
    const sctx = slide.getContext('2d');
    drawSlide(sctx, W, H, settings, crop, {
      index: k + 1,
      total: items.length,
      wantW: (b.x1 - b.x0) * K,
      adj: adj ? adj[it.pi + ':' + it.seg.id] : null,
    });

    const png = await new Promise((res) => slide.toBlob(res, 'image/png'));
    const jpg = await new Promise((res) => slide.toBlob(res, 'image/jpeg', 0.93));
    out.push({ png, jpg });

    crop.width = 0; crop.height = 0;
    slide.width = 0; slide.height = 0;

    if (onProgress) onProgress(k + 1, items.length);
    await sleep(0);
  }

  return { slides: out, W, H, K };
}

export async function makePdf(slides, sizeKey) {
  const { PDFDocument } = window.PDFLib;
  const doc = await PDFDocument.create();
  const { w, h } = ptSize(sizeKey);
  doc.setTitle('سلايدات الأسئلة');
  doc.setCreator('سلايدات الأسئلة');

  for (const s of slides) {
    const bytes = new Uint8Array(await s.jpg.arrayBuffer());
    const img = await doc.embedJpg(bytes);
    const page = doc.addPage([w, h]);
    page.drawImage(img, { x: 0, y: 0, width: w, height: h });
  }
  const bytes = await doc.save();
  return new Blob([bytes], { type: 'application/pdf' });
}

export async function makeZipFile(slides, baseName) {
  const files = [];
  for (let i = 0; i < slides.length; i++) {
    const buf = new Uint8Array(await slides[i].png.arrayBuffer());
    const n = String(i + 1).padStart(2, '0');
    files.push({ name: `${baseName}-${n}.png`, data: buf });
  }
  return makeZip(files);
}
