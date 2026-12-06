// detect.js — يقترح حدود الأسئلة على صفحة PDF.
// كل الإحداثيات بنقاط (pt) وبمحور Y من فوق لتحت.

const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const BULLET = /^[\s\u200e\u200f\u202a-\u202e\u2066-\u2069•·●▪◦‣⁃*✎✔\-–—]+/;
const PRESENTATION = /[\uFB50-\uFDFF\uFE70-\uFEFF]/;

// ١) ٢- ٣. ١:
const AR_START = /^([\u0660-\u0669\u06F0-\u06F9]{1,2})\s*(?:[\)\-–—:\u066B\u060C]|\.(?=\s|$))\s*/;
// 1) 2- 3. (1)
const LA_START = /^\(?\s*(\d{1,3})\s*(?:[\)\-–—:]|\.(?=\s|$))\s*/;
// س1) س ٢-
const SIN_START = /^س\s*[\.\-]?\s*([\u0660-\u0669\d]{1,2})\s*[\)\-\.:]\s*/;
// Q1 / Question 2 / No.3
const EN_START = /^(?:Q|Question|No)\s*\.?\s*(\d{1,3})\s*[\)\-\.:]?\s*/i;
// رقم في آخر السطر — بيحصل لما الـ PDF يطلع النص بترتيب بصري معكوس
const AR_END = /\(\s*([\u0660-\u0669\u06F0-\u06F9]{1,2})\s*$/;
const LA_END = /\(\s*(\d{1,3})\s*$/;

const HEAD_WORDS = /^(?:الوحدة|الدرس|الفصل|الباب|المراجعة|مراجعة|أول[اً]|ثاني[اً]|ثالث[اً]|رابع[اً]|خامس[اً]|تمرين|تمارين|أسئلة|اختبر|أكمل|Choose|Solve|Answer|Exercises?|Units?|Lessons?|Sections?|Test|Chapter)(?=\s|:|$)/i;

const PAD_Y = 3;
const PAD_X = 3;

function median(arr) {
  if (!arr.length) return 10;
  const a = [...arr].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/* ------------------------------------------------------------------ */
/* السطور                                                             */
/* ------------------------------------------------------------------ */

export function buildLines(items, pdfjsLib, viewport) {
  const parts = [];
  for (const it of items) {
    const raw = it.str;
    if (!raw || !raw.replace(/\s/g, '')) continue;
    const m = pdfjsLib.Util.transform(viewport.transform, it.transform);
    const size = Math.abs(it.height) || Math.hypot(m[2], m[3]) || 10;
    const x = m[4];
    const y = m[5];
    const w = Math.abs(it.width) || 0;
    parts.push({ s: raw, x, x2: x + w, y, size });
  }
  if (!parts.length) return [];

  parts.sort((a, b) => a.y - b.y || a.x - b.x);

  const groups = [];
  for (const p of parts) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g.y - p.y) <= Math.max(2.5, 0.4 * Math.max(g.size, p.size))) {
      g.items.push(p);
      g.size = Math.max(g.size, p.size);
      g.y = Math.min(g.y, p.y);
    } else {
      groups.push({ y: p.y, size: p.size, items: [p] });
    }
  }

  const lines = [];
  for (const g of groups) {
    let text = '';
    let prev = null;
    for (const it of g.items) {
      if (prev) {
        const gap = Math.max(prev.x, it.x) - Math.min(prev.x2, it.x2);
        if (gap > 0.18 * g.size && !/\s$/.test(text)) text += ' ';
      }
      text += it.s;
      prev = it;
    }
    text = text.replace(BIDI, '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const x0 = Math.min(...g.items.map((i) => i.x));
    const x1 = Math.max(...g.items.map((i) => i.x2));
    lines.push({
      text,
      x0,
      x1,
      size: g.size,
      top: g.y - 0.95 * g.size,
      bottom: g.y + 0.35 * g.size,
    });
  }
  lines.sort((a, b) => a.top - b.top);
  return lines;
}

function dropFurniture(lines, H) {
  return lines.filter((l) => {
    const t = l.text.replace(/\s/g, '');
    const numeric = /^[\u0660-\u0669\d]{1,4}$/.test(t);
    if (!numeric) return true;
    return l.bottom < H * 0.93 && l.top > H * 0.07;
  });
}

/* ------------------------------------------------------------------ */
/* التصنيف                                                            */
/* ------------------------------------------------------------------ */

function normalize(raw) {
  const hasPres = PRESENTATION.test(raw);
  const t = raw.replace(BIDI, '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  return { t, rev: hasPres ? [...t].reverse().join('') : null };
}

function numberAt(c) {
  const s = c.replace(BULLET, '');
  if (s.length < 2) return null;
  let m = AR_START.exec(s) || LA_START.exec(s) || SIN_START.exec(s) || EN_START.exec(s);
  if (m) return m[1] || '';
  m = AR_END.exec(s) || LA_END.exec(s);
  if (m) return m[1] || '';
  return null;
}

function headingAt(c, line, med) {
  const s = c.replace(BULLET, '');
  if (!s || s.length > 90) return false;
  if (/[=×÷]/.test(s)) return false;
  if (HEAD_WORDS.test(s)) return true;
  if (line.size >= med * 1.2 && s.length <= 60) return true;
  return false;
}

export function classifyStart(line, med) {
  const { t, rev } = normalize(line.text);
  const cands = rev ? [t, rev] : [t];

  for (const c of cands) if (headingAt(c, line, med)) return { type: 'h', num: '' };
  for (const c of cands) {
    const n = numberAt(c);
    if (n !== null) return { type: 'q', num: n };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* المقاطع من السطور                                                  */
/* ------------------------------------------------------------------ */

function segmentsFromLines(lines, W, H, med) {
  const anchors = [];
  for (const l of lines) {
    const c = classifyStart(l, med);
    if (!c) continue;
    const last = anchors[anchors.length - 1];
    if (last && l.top - last.line.top < med * 0.9) continue;
    anchors.push({ ...c, line: l });
  }
  if (!anchors.length) return [];

  const contentBottom = Math.max(...lines.map((l) => l.bottom));
  const segs = [];
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const next = anchors[i + 1];
    const y0 = Math.max(0, a.line.top - PAD_Y);
    let y1;
    if (a.type === 'h') {
      y1 = Math.min(next ? next.line.top - PAD_Y : H, a.line.bottom + PAD_Y * 2);
    } else {
      y1 = next ? next.line.top - PAD_Y : Math.min(H, contentBottom + PAD_Y);
    }
    if (y1 - y0 < med * 0.8) y1 = y0 + med * 0.8;
    segs.push({ y0, y1, type: a.type, num: a.num, inc: a.type === 'q', src: 'text' });
  }
  for (let i = 0; i < segs.length - 1; i++) {
    if (segs[i].y1 > segs[i + 1].y0) segs[i].y1 = segs[i + 1].y0;
  }

  // حدود أفقية لكل سؤال على حدة (عشان القصّة تبقى على قد الكلام)
  for (const sg of segs) {
    const inside = lines.filter((l) => l.top >= sg.y0 - 2 && l.top <= sg.y1 - 1);
    const pool = inside.length ? inside : lines.filter((l) => l.bottom > sg.y0 && l.top < sg.y1);
    if (pool.length) {
      sg.x0 = Math.max(0, Math.min(...pool.map((l) => l.x0)) - PAD_X);
      sg.x1 = Math.min(W, Math.max(...pool.map((l) => l.x1)) + PAD_X);
    } else {
      sg.x0 = 0;
      sg.x1 = W;
    }
  }
  return segs.filter((s) => s.y1 - s.y0 > 4);
}

/* ------------------------------------------------------------------ */
/* تحليل الحبر (صفحات مصوّرة)                                          */
/* ------------------------------------------------------------------ */

export async function inkSegments(page, renderPage) {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(1.8, 1100 / base.width);
  const { canvas } = await renderPage(page, scale);
  const W = canvas.width, H = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, W, H).data;

  const rowInk = new Uint32Array(H);
  const rowL = new Int32Array(H).fill(-1);
  const rowR = new Int32Array(H).fill(-1);
  const step = W > 1400 ? 2 : 1;

  for (let y = 0; y < H; y++) {
    const off = y * W * 4;
    let c = 0, first = -1, last = -1;
    for (let x = 0; x < W; x += step) {
      const i = off + x * 4;
      const lum = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      if (lum < 190) {
        c++;
        if (first < 0) first = x;
        last = x;
      }
    }
    rowInk[y] = c;
    rowL[y] = first;
    rowR[y] = last;
  }

  const rowMin = Math.max(2, W * 0.003);

  // ١) سطور النص (فجوات صغيرة)
  const lines = [];
  let start = -1, gap = 0;
  const lineGap = 3;
  for (let y = 0; y < H; y++) {
    if (rowInk[y] > rowMin) {
      if (start < 0) start = y;
      gap = 0;
    } else if (start >= 0) {
      gap++;
      if (gap >= lineGap) {
        lines.push([start, y - gap]);
        start = -1; gap = 0;
      }
    }
  }
  if (start >= 0) lines.push([start, H - 1]);
  if (!lines.length) return { segments: [], x0: 0, x1: base.width, lines: 0 };

  // حدود كل سطر
  const lineInfo = lines.map(([a, b]) => {
    let xL = W, xR = 0;
    for (let y = a; y <= b; y++) {
      if (rowL[y] >= 0) { xL = Math.min(xL, rowL[y]); xR = Math.max(xR, rowR[y]); }
    }
    return { a, b, xL: xL === W ? 0 : xL, xR };
  });
  const contentL = Math.min(...lineInfo.map((l) => l.xL));
  const contentR = Math.max(...lineInfo.map((l) => l.xR));
  const spanW = Math.max(1, contentR - contentL);

  // ٢) الفجوات بين السطور
  const gaps = [];
  for (let i = 1; i < lineInfo.length; i++) gaps.push(lineInfo[i].a - lineInfo[i - 1].b);
  const medGap = gaps.length ? median(gaps) : 0;
  const splitAt = Math.max(medGap * 1.9, medGap + 8, 8);

  // سطر جديد يبدأ سؤال لما اللي قبله ماوصلش لآخر السطر (مش مقطوع)
  const flush = (l) => (l.xL - contentL) < 0.045 * spanW;

  // ٣) تجميع السطور في أسئلة
  const bands = [];
  let cur = [lineInfo[0].a, lineInfo[0].b];
  for (let i = 1; i < lineInfo.length; i++) {
    const gap = lineInfo[i].a - lineInfo[i - 1].b;
    const cont = flush(lineInfo[i - 1]) && gap <= splitAt;
    if (cont) {
      cur[1] = lineInfo[i].b;
    } else {
      bands.push(cur);
      cur = [lineInfo[i].a, lineInfo[i].b];
    }
  }
  bands.push(cur);

  // ٤) حدود أفقية
  let cx0 = W, cx1 = 0;
  for (let y = 0; y < H; y++) {
    if (rowL[y] >= 0) { cx0 = Math.min(cx0, rowL[y]); cx1 = Math.max(cx1, rowR[y]); }
  }
  if (cx0 > cx1) { cx0 = 0; cx1 = W - 1; }

  const segs = bands
    .filter(([a, b]) => (b - a) > 3)
    .map(([a, b]) => {
      let bx0 = W, bx1 = 0;
      for (let y = a; y <= b; y++) {
        if (rowL[y] >= 0) { bx0 = Math.min(bx0, rowL[y]); bx1 = Math.max(bx1, rowR[y]); }
      }
      if (bx0 > bx1) { bx0 = 0; bx1 = W - 1; }
      return {
        y0: Math.max(0, a / scale - PAD_Y),
        y1: Math.min(base.height, b / scale + PAD_Y),
        x0: Math.max(0, bx0 / scale - PAD_X),
        x1: Math.min(base.width, bx1 / scale + PAD_X),
        type: 'q',
        num: '',
        inc: true,
        src: 'ink',
      };
    });

  return {
    segments: segs,
    x0: Math.max(0, cx0 / scale - PAD_X),
    x1: Math.min(base.width, cx1 / scale + PAD_X),
    lines: lines.length,
    debug: { nLines: lines.length, medGap: Math.round(medGap), splitAt: Math.round(splitAt), gaps: gaps.map(Math.round) },
  };
}

/* ------------------------------------------------------------------ */
/* التحليل الكامل                                                     */
/* ------------------------------------------------------------------ */

export async function analyzePage(page, pdfjsLib, renderPage, opts = {}) {
  const vp = page.getViewport({ scale: 1 });
  const W = vp.width, H = vp.height;

  let lines = [];
  if (!opts.forceInk) {
    try {
      const tc = await page.getTextContent();
      lines = buildLines(tc.items, pdfjsLib, vp);
    } catch (e) {
      lines = [];
    }
  }
  lines = dropFurniture(lines, H);
  const chars = lines.reduce((a, l) => a + l.text.replace(/\s/g, '').length, 0);
  const hasText = !opts.forceInk && lines.length >= 2 && chars >= 25;

  if (hasText) {
    const med = median(lines.map((l) => l.size));
    const x0 = Math.max(0, Math.min(...lines.map((l) => l.x0)) - PAD_X);
    const x1 = Math.min(W, Math.max(...lines.map((l) => l.x1)) + PAD_X);
    const segs = segmentsFromLines(lines, W, H, med);
    const qCount = segs.filter((s) => s.type === 'q').length;
    return { W, H, x0, x1, segments: segs, source: 'text', flagged: qCount === 0 };
  }

  const ink = await inkSegments(page, renderPage);
  return {
    W, H,
    x0: ink.x0,
    x1: ink.x1,
    segments: ink.segments,
    source: 'ink',
    flagged: ink.segments.length < 2,
    debug: ink.debug,
  };
}
