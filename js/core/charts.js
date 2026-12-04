// Tiny dependency-free SVG charts (work offline, follow the theme through CSS variables).
import { esc, fmtCompact } from './utils.js';

const W = 320;
const nice = (max) => {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max)); const m = max / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
};

function frame(h, top, labels, yMax, yFmt, pad) {
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const y = top + ((h - top - 20) * i) / 4;
    g += `<line x1="${pad}" x2="${W - 6}" y1="${y}" y2="${y}" class="ch-grid"/>`;
    g += `<text x="${pad - 4}" y="${y + 3}" class="ch-tick" text-anchor="end">${esc(yFmt(yMax * (1 - i / 4)))}</text>`;
  }
  return g;
}

function xLabels(labels, h, pad, step) {
  const n = labels.length; if (!n) return '';
  const every = Math.max(1, Math.ceil(n / (step || 6)));
  let out = '';
  labels.forEach((l, i) => {
    if (i % every !== 0 && i !== n - 1) return;
    const x = n === 1 ? (pad + W - 6) / 2 : pad + ((W - 6 - pad) * i) / (n - 1);
    out += `<text x="${x}" y="${h - 4}" class="ch-tick" text-anchor="middle">${esc(l)}</text>`;
  });
  return out;
}

// series: [{ name, color: 'var(--c-…)', data: [number|null], dashed }]
export function lineChart({ labels = [], series = [], height = 170, yFmt = (v) => fmtCompact(v), empty = 'No data yet' }) {
  const all = series.flatMap((s) => s.data).filter((v) => v !== null && v !== undefined);
  if (!all.length) return `<div class="chart-empty">${esc(empty)}</div>`;
  const yMax = nice(Math.max(...all)); const pad = 34; const top = 8; const h = height;
  const n = labels.length;
  const px = (i) => (n === 1 ? (pad + W - 6) / 2 : pad + ((W - 6 - pad) * i) / (n - 1));
  const py = (v) => top + (h - top - 20) * (1 - v / yMax);
  let svg = frame(h, top, labels, yMax, yFmt, pad);
  for (const s of series) {
    let d = ''; let pen = false; let last = null;
    s.data.forEach((v, i) => {
      if (v === null || v === undefined) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${px(i).toFixed(1)} ${py(v).toFixed(1)} `; pen = true; last = [px(i), py(v)];
    });
    svg += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" ${s.dashed ? 'stroke-dasharray="5 4"' : ''}/>`;
    if (last && !s.dashed) svg += `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.6" fill="${s.color}"/>`;
  }
  svg += xLabels(labels, h, pad);
  const legend = series.length > 1 ? `<div class="ch-legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return `<div class="chart"><svg viewBox="0 0 ${W} ${h}" role="img" preserveAspectRatio="xMidYMid meet">${svg}</svg>${legend}</div>`;
}

// groups: single series  { labels, data, color }  or paired bars { labels, a:{name,color,data}, b:{...} }
export function barChart({ labels = [], data = null, color = 'var(--c-primary)', a = null, b = null, height = 170, yFmt = (v) => fmtCompact(v), empty = 'No data yet' }) {
  const sets = a && b ? [a, b] : [{ name: '', color, data: data || [] }];
  const all = sets.flatMap((s) => s.data).filter((v) => v);
  if (!all.length) return `<div class="chart-empty">${esc(empty)}</div>`;
  const yMax = nice(Math.max(...all)); const pad = 34; const top = 8; const h = height; const n = labels.length;
  const slot = (W - 6 - pad) / Math.max(1, n); const bw = Math.min(26, (slot * 0.7) / sets.length);
  let svg = frame(h, top, labels, yMax, yFmt, pad);
  labels.forEach((l, i) => {
    const cx = pad + slot * i + slot / 2;
    sets.forEach((s, j) => {
      const v = s.data[i] || 0; const bh = (h - top - 20) * (v / yMax);
      const x = cx - (bw * sets.length) / 2 + bw * j;
      svg += `<rect x="${x.toFixed(1)}" y="${(h - 20 - bh).toFixed(1)}" width="${Math.max(0.6, bw - 1.5).toFixed(1)}" height="${Math.max(0, bh).toFixed(1)}" rx="3" fill="${s.color}"><title>${esc(l)}: ${esc(yFmt(v))}</title></rect>`;
    });
    if (n <= 12 || i % Math.ceil(n / 8) === 0) svg += `<text x="${cx}" y="${h - 4}" class="ch-tick" text-anchor="middle">${esc(l)}</text>`;
  });
  const legend = a && b ? `<div class="ch-legend">${sets.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return `<div class="chart"><svg viewBox="0 0 ${W} ${h}" role="img" preserveAspectRatio="xMidYMid meet">${svg}</svg>${legend}</div>`;
}

// Horizontal share bars: rows [{ name, value }]
export function shareBars(rows, { fmt = (v) => fmtCompact(v), colors = [] } = {}) {
  const total = rows.reduce((a, r) => a + r.value, 0);
  if (!total) return '<div class="chart-empty">Nothing to show yet</div>';
  const palette = colors.length ? colors : ['var(--c-primary)', 'var(--c-yolk)', 'var(--c-blue)', 'var(--c-green)', 'var(--c-purple)', 'var(--c-red)', 'var(--c-teal)'];
  return `<div class="share-bars">${rows.map((r, i) => {
    const pct = (r.value / total) * 100;
    return `<div class="sb-row"><div class="sb-head"><span class="sb-name"><i style="background:${palette[i % palette.length]}"></i>${esc(r.name)}</span><span class="sb-val">${esc(fmt(r.value))} <small>${pct.toFixed(0)}%</small></span></div>
      <div class="sb-track"><div class="sb-fill" style="width:${Math.max(2, pct).toFixed(1)}%;background:${palette[i % palette.length]}"></div></div></div>`;
  }).join('')}</div>`;
}

// Circular progress for "day X of Y"
export function ring(pct, label, sub = '', color = 'var(--c-primary)') {
  const r = 26; const c = 2 * Math.PI * r; const p = Math.max(0, Math.min(100, pct));
  return `<div class="ring"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="${r}" class="ring-bg"/><circle cx="32" cy="32" r="${r}" class="ring-fg" stroke="${color}" stroke-dasharray="${((c * p) / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 32 32)"/></svg>
    <div class="ring-text"><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div></div>`;
}
