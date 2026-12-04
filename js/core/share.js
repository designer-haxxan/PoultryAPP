// Printing / PDF and WhatsApp sharing.
import { esc, dateLocale } from './utils.js';
import { getSettings } from './settings.js';
import { CONFIG } from '../config.js';

// Prints a report. On phones the print dialog offers "Save as PDF", which is how PDF export works offline.
export function printHTML(html, { title = '', landscape = false } = {}) {
  const area = document.getElementById('print-area');
  const b = getSettings().business;
  area.innerHTML = `<div class="print-report ${landscape ? 'landscape' : ''}">
    <div class="pr-head"><div><div class="pr-biz">${esc(b.name)}</div><div class="pr-sub">${esc([b.phone, b.address].filter(Boolean).join(' · '))}</div></div>
    <div class="pr-title">${esc(title)}</div></div>${html}
    <div class="pr-foot">Made with Poultry Munshi · ${new Date().toLocaleString(dateLocale())}</div></div>`;
  const prevTitle = document.title;
  document.title = title || prevTitle;
  const done = () => { document.title = prevTitle; area.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 60);
}

// 0300-1234567 → 923001234567
export function normalizePhone(raw, cc = getSettings().whatsapp?.countryCode || CONFIG.DEFAULT_COUNTRY_CODE) {
  let d = String(raw || '').replace(/[^\d+]/g, '');
  if (!d) return '';
  if (d.startsWith('+')) return d.slice(1);
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0')) return cc + d.slice(1);
  return d.startsWith(cc) ? d : cc + d;
}

// Opens WhatsApp with the message filled in; the user presses Send.
export function shareWhatsApp(text, phone = '') {
  const p = normalizePhone(phone);
  const url = `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener');
}
