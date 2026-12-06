// slide.js — رسم الشريحة: قصّة السؤال فوق + مساحة حل تحت.

export const SIZES = {
  '16:9': { mm: [338.67, 190.5], label: 'شريحة 16:9' },
  '4:3': { mm: [254, 190.5], label: 'شريحة 4:3' },
  a4l: { mm: [297, 210], label: 'A4 عرضي' },
  a4p: { mm: [210, 297], label: 'A4 طولي' },
};

export const DEFAULTS = {
  size: '16:9',
  marginMm: 10,
  writing: 35,          // نسبة مساحة الحل من ارتفاع الشريحة
  headR: 'سلسلة العبقري',
  headL: '',
  footName: 'مستر أحمد شعبان الخولي',
  footPhone: '01005290402',
  rules: false,
  pageNo: true,
};

export function pxSize(sizeKey, dpi) {
  const [w, h] = SIZES[sizeKey].mm;
  return { W: Math.round((w / 25.4) * dpi), H: Math.round((h / 25.4) * dpi) };
}

export function ptSize(sizeKey) {
  const [w, h] = SIZES[sizeKey].mm;
  return { w: (w / 25.4) * 72, h: (h / 25.4) * 72 };
}

/** مستطيل المحتوى (بعد الهوامش والهيدر والفوتر). */
export function layout(W, H, s) {
  const pxPerMm = W / SIZES[s.size].mm[0];
  const margin = s.marginMm * pxPerMm;
  const headerH = (s.headR || s.headL) ? Math.max(H * 0.095, 11 * pxPerMm) : H * 0.03;
  const footerH = (s.footName || s.footPhone) ? Math.max(H * 0.07, 8 * pxPerMm) : H * 0.02;
  return {
    pxPerMm,
    margin,
    headerH,
    footerH,
    x: margin,
    y: margin + headerH,
    w: W - 2 * margin,
    h: H - 2 * margin - headerH - footerH,
  };
}

function fit(ctx, text, maxW, size, weight) {
  let s = size;
  for (let i = 0; i < 12; i++) {
    ctx.font = `${weight} ${s}px CairoApp, "Noto Sans Arabic", sans-serif`;
    if (ctx.measureText(text).width <= maxW) break;
    s *= 0.92;
  }
  return s;
}

/**
 * يرسم شريحة واحدة.
 * img: canvas أو ImageBitmap للقصّة.
 */
export function drawSlide(ctx, W, H, s, img, info = {}) {
  const L = layout(W, H, s);
  const navy = '#12314f';
  const gold = '#c8a24a';
  const dim = '#5d7186';

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'middle';

  /* ---------- الهيدر ---------- */
  if (s.headR || s.headL) {
    const headY = L.margin + L.headerH * 0.5;
    const gap = 14;
    const halfW = (W - 2 * L.margin - gap) / 2;

    if (s.headR) {
      const size = fit(ctx, s.headR, halfW * 0.95, H * 0.042, 700);
      ctx.font = `700 ${size}px CairoApp, "Noto Sans Arabic", sans-serif`;
      ctx.fillStyle = navy;
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillText(s.headR, W - L.margin, headY);
    }
    if (s.headL) {
      const size = fit(ctx, s.headL, halfW * 0.95, H * 0.032, 600);
      ctx.font = `600 ${size}px CairoApp, "Noto Sans Arabic", sans-serif`;
      ctx.fillStyle = dim;
      ctx.direction = 'rtl';
      ctx.textAlign = 'left';
      ctx.fillText(s.headL, L.margin, headY);
    }
    ctx.fillStyle = gold;
    ctx.fillRect(L.margin, L.margin + L.headerH - Math.max(1.5, H * 0.004), W - 2 * L.margin, Math.max(1.5, H * 0.004));
  }

  /* ---------- الفوتر ---------- */
  if (s.footName || s.footPhone) {
    const fy = H - L.margin - L.footerH * 0.5;
    const size = H * 0.024;
    ctx.font = `600 ${size}px CairoApp, "Noto Sans Arabic", sans-serif`;
    ctx.fillStyle = dim;
    ctx.direction = 'rtl';
    if (s.footName) { ctx.textAlign = 'right'; ctx.fillText(s.footName, W - L.margin, fy); }
    if (s.footPhone) {
      ctx.textAlign = 'left';
      ctx.direction = 'ltr';
      ctx.fillText(s.footPhone, L.margin, fy);
      ctx.direction = 'rtl';
    }
    if (s.pageNo && info.index) {
      ctx.textAlign = 'center';
      ctx.direction = 'rtl';
      ctx.fillStyle = '#8a9aab';
      const ar = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
      ctx.direction = 'ltr';
      ctx.fillText(`${ar(info.index)} / ${ar(info.total)}`, W / 2, fy);
      ctx.direction = 'rtl';
    }
    ctx.strokeStyle = '#e3e8ee';
    ctx.lineWidth = Math.max(1, H * 0.0015);
    ctx.beginPath();
    ctx.moveTo(L.margin, H - L.margin - L.footerH);
    ctx.lineTo(W - L.margin, H - L.margin - L.footerH);
    ctx.stroke();
  }

  /* ---------- الصورة ---------- */
  const writeH = Math.max(0.15, s.writing / 100) * L.h;
  const zoneH = L.h - writeH;
  const adj = info.adj || null;
  const k = adj ? Math.max(0.5, Math.min(1.5, adj.scale || 1)) : 1;
  let drawW = (info.wantW ? Math.min(L.w, info.wantW) : L.w) * k;
  let drawH = img && img.height ? drawW * (img.height / img.width) : 0;
  if (drawH > zoneH * k) {
    drawH = zoneH * k;
    drawW = drawH * (img.width / img.height);
  }
  if (img && drawW > 0) {
    const dx = L.x + (L.w - drawW) / 2 + (adj ? (adj.dx || 0) * L.w : 0);
    const dy = L.y + Math.max(0, (zoneH - drawH) / 2) + (adj ? (adj.dy || 0) * zoneH : 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.x, L.y, L.w, zoneH);
    ctx.clip();
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
  }

  /* ---------- مساحة الحل ---------- */
  const writeTop = L.y + zoneH;

  if (s.rules && writeH > H * 0.06) {
    const step = H * 0.055;
    ctx.strokeStyle = '#eceff3';
    ctx.lineWidth = Math.max(1, H * 0.0012);
    for (let y = writeTop + step; y < L.y + L.h - 2; y += step) {
      ctx.beginPath();
      ctx.moveTo(L.x, y);
      ctx.lineTo(W - L.x, y);
      ctx.stroke();
    }
  } else if (writeH > H * 0.03) {
    ctx.strokeStyle = '#eef1f5';
    ctx.lineWidth = Math.max(1, H * 0.0012);
    ctx.beginPath();
    ctx.moveTo(L.x, writeTop);
    ctx.lineTo(W - L.x, writeTop);
    ctx.stroke();
  }

  ctx.restore();
}

export async function ensureFonts() {
  if (!document.fonts) return;
  try {
    await Promise.all([
      document.fonts.load('700 40px CairoApp'),
      document.fonts.load('600 24px CairoApp'),
      document.fonts.load('400 20px CairoApp'),
    ]);
    await document.fonts.ready;
  } catch (e) { /* الخط مش حرج */ }
}
