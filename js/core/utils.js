// Small, dependency-free helpers shared by all modules.

export const isUrdu = () => { try { return JSON.parse(localStorage.getItem('pm.settings') || '{}').language === 'ur'; } catch { return false; } };
// Urdu month/day names with Latin digits in Urdu mode, browser default otherwise.
export const dateLocale = () => (isUrdu() ? 'ur-PK-u-nu-latn' : 'en-GB');

export const uuid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  }));

export const round0 = (n) => Math.round(Number(n) || 0);
export const round1 = (n) => Math.round((Number(n) + Number.EPSILON) * 10) / 10;
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const sum = (list, fn = (x) => x) => list.reduce((a, x) => a + (Number(fn(x)) || 0), 0);

export function num(v, def = 0) {
  if (v === null || v === undefined || v === '') return def;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : def;
}

// ---------- dates (always local 'YYYY-MM-DD' strings) ----------
const pad = (n) => String(n).padStart(2, '0');
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => localDate();
export const nowISO = () => new Date().toISOString();
const parse = (s) => new Date(s + 'T00:00:00');
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return localDate(d); };
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
export const monthStart = (s = today()) => s.slice(0, 8) + '01';
export const monthKey = (s) => s.slice(0, 7);
export const daysInMonth = (key) => { const [y, m] = key.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export function weekStart(s = today()) { const d = parse(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return localDate(d); }
export function fmtDate(s, opts = { day: '2-digit', month: 'short', year: 'numeric' }) {
  if (!s) return '';
  return new Date(s.length === 10 ? s + 'T00:00:00' : s).toLocaleDateString(dateLocale(), opts);
}
export const fmtDay = (s) => fmtDate(s, { day: 'numeric', month: 'short' });
export const fmtWeekday = (s) => fmtDate(s, { weekday: 'short' });
export function fmtDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString(dateLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// ---------- numbers: lakh/crore grouping as used in Pakistan (1,00,000) ----------
const intFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const f1Fmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });
const f2Fmt = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtNum = (n) => intFmt.format(Math.round(Number(n) || 0));
export const fmtDec = (n, d = 1) => (d === 0 ? intFmt : d === 2 ? f2Fmt : f1Fmt).format(Number(n) || 0);
export const fmtPct = (n, d = 1) => `${fmtDec(n, d)}%`;
export function fmtCompact(n) {
  const v = Math.abs(Number(n) || 0); const s = n < 0 ? '-' : '';
  if (v >= 1e7) return `${s}${f2Fmt.format(v / 1e7).replace(/\.?0+$/, '')} Cr`;
  if (v >= 1e5) return `${s}${f2Fmt.format(v / 1e5).replace(/\.?0+$/, '')} Lac`;
  if (v >= 1e4) return `${s}${f1Fmt.format(v / 1e3)}k`;
  return s + intFmt.format(v);
}

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c]);
export const lc = (s) => String(s ?? '').trim().toLowerCase();
export const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export const groupBy = (list, key) => {
  const m = new Map();
  const fn = typeof key === 'function' ? key : (x) => x[key];
  for (const x of list) { const k = fn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
};

export function downloadFile(filename, content, mime = 'application/octet-stream') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function toCSV(rows) {
  return '﻿' + rows.map((r) => r.map((v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');
}

// Resize & compress an image file to a small JPEG data URL (bill / challan photos).
export function compressImage(file, maxSize = 900, quality = 0.7) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Not an image file'));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read image')); };
    img.src = url;
  });
}

export class AppError extends Error {
  constructor(message, code = 'APP') { super(message); this.code = code; }
}
