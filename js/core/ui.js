// UI helpers: toasts, modals, forms, steppers, pickers, action sheets, loading and empty states.
import { esc, debounce } from './utils.js';

const $ = window.jQuery;

export function toast(message, type = 'success', ms = 3200) {
  const icons = { success: 'check-circle-fill', danger: 'x-octagon-fill', warning: 'exclamation-triangle-fill', info: 'info-circle-fill' };
  const $t = $(`<div class="toast align-items-center text-bg-${type} border-0" role="alert" aria-live="assertive" aria-atomic="true">
      <div class="d-flex"><div class="toast-body"><i class="bi bi-${icons[type] || icons.info} me-2"></i><span class="t-msg"></span></div>
      <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button></div></div>`);
  $t.find('.t-msg').text(message);
  $('#toast-container').append($t);
  const t = new bootstrap.Toast($t[0], { delay: ms });
  $t.on('hidden.bs.toast', () => $t.remove());
  t.show();
}
export const toastError = (err) => {
  console.error(err);
  toast(err?.message || String(err), 'danger', 5000);
};

// ---------- modals (stack-safe: a picker opened from a form always sits on top) ----------
let modalDepth = 0;
export function modal({ title, body = '', footer = null, size = '', scrollable = true, fullscreenMobile = true, static: isStatic = false, cls = '' }) {
  const $m = $(`<div class="modal fade ${cls}" tabindex="-1" aria-hidden="true">
    <div class="modal-dialog ${size ? 'modal-' + size : ''} ${scrollable ? 'modal-dialog-scrollable' : ''} ${fullscreenMobile ? 'modal-fullscreen-sm-down' : ''} modal-dialog-centered">
      <div class="modal-content">
        <div class="modal-header"><h5 class="modal-title">${esc(title)}</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
        <div class="modal-body">${body}</div>
        ${footer !== null ? `<div class="modal-footer">${footer}</div>` : ''}
      </div></div></div>`);
  $('body').append($m);
  const z = 1060 + modalDepth * 20; modalDepth++;
  $m.css('z-index', z);
  const bs = new bootstrap.Modal($m[0], isStatic ? { backdrop: 'static', keyboard: false } : {});
  const closed = new Promise((res) => $m.on('hidden.bs.modal', () => {
    modalDepth = Math.max(0, modalDepth - 1);
    bs.dispose(); $m.remove(); res();
    if ($('.modal.show').length) $('body').addClass('modal-open'); // keep scroll-lock while an outer modal is still open
  }));
  bs.show();
  setTimeout(() => $('.modal-backdrop').not('[data-z]').last().attr('data-z', z).css('z-index', z - 5), 0);
  return { $el: $m, close: () => bs.hide(), closed, bs };
}

// Form dialog. onSubmit receives (values, $el); return a value to close, throw to show an error.
export function formModal({ title, body, submitLabel = 'Save', submitClass = 'btn-primary', size = '', onSubmit, onShown, footerLeft = '', cls = '' }) {
  return new Promise((resolve) => {
    let result = null;
    const m = modal({
      title, size, cls: `form-modal ${cls}`,
      body: `<form novalidate autocomplete="off">${body}<div class="alert alert-danger py-2 small d-none form-error mt-3 mb-0"></div><button type="submit" class="d-none"></button></form>`,
      footer: `${footerLeft}<button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
               <button type="button" class="btn ${submitClass} btn-submit flex-grow-1">${esc(submitLabel)}</button>`,
    });
    const $f = m.$el.find('form');
    m.$el.on('shown.bs.modal', () => { if (onShown) onShown(m.$el); else m.$el.find('input:not([type=hidden]),select,textarea').filter(':visible').first().trigger('focus'); });
    let busy = false;
    const submit = async (e) => {
      e?.preventDefault();
      if (busy) return;
      busy = true;
      const $btn = m.$el.find('.btn-submit').prop('disabled', true);
      m.$el.find('.form-error').addClass('d-none');
      try {
        const values = Object.fromEntries(new FormData($f[0]).entries());
        $f.find('input[type=checkbox]').each(function () { if (this.name) values[this.name] = this.checked; });
        const r = await onSubmit(values, m.$el);
        if (r !== undefined && r !== false) { result = r; m.close(); }
      } catch (err) {
        console.warn(err);
        m.$el.find('.form-error').text(err.message || String(err)).removeClass('d-none').get(0)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } finally { busy = false; $btn.prop('disabled', false); }
    };
    $f.on('submit', submit);
    m.$el.find('.btn-submit').on('click', submit);
    m.$el.data('modal', m);
    m.closed.then(() => resolve(result));
  });
}

export function confirmDialog(message, { title = 'Please confirm', okLabel = 'Confirm', okClass = 'btn-primary', html = false } = {}) {
  return new Promise((resolve) => {
    let ok = false;
    const m = modal({
      title, fullscreenMobile: false, scrollable: false, size: 'sm',
      body: html ? message : `<p class="mb-0">${esc(message)}</p>`,
      footer: `<button class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn ${okClass} btn-ok flex-grow-1">${esc(okLabel)}</button>`,
    });
    m.$el.find('.btn-ok').on('click', () => { ok = true; m.close(); });
    m.closed.then(() => resolve(ok));
  });
}

// A bottom sheet of big tappable actions. items: [{ icon, label, sub, danger, onClick }]
export function actionSheet(title, items) {
  return new Promise((resolve) => {
    const m = modal({
      title, fullscreenMobile: false, scrollable: true, size: 'sm', cls: 'sheet',
      body: `<div class="sheet-list">${items.filter(Boolean).map((it, i) => `<button type="button" class="sheet-item ${it.danger ? 'text-danger' : ''}" data-i="${i}">
        <i class="bi bi-${it.icon || 'dot'}"></i><span><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span></button>`).join('')}</div>`,
    });
    const list = items.filter(Boolean);
    m.$el.on('click', '[data-i]', async function () { const it = list[+this.dataset.i]; m.close(); await m.closed; resolve(it.label); await it.onClick?.(); });
    m.closed.then(() => resolve(null));
  });
}

// Searchable list picker. search(q) => [{ title, subtitle, right, value }]
export function pick({ title, search, noneLabel = null, placeholder = 'Search…', addNew = null }) {
  return new Promise((resolve) => {
    let result; // undefined = cancelled
    const m = modal({
      title, size: 'md', cls: 'picker',
      body: `<input type="search" class="form-control mb-2 pick-q" placeholder="${esc(placeholder)}" autocomplete="off">
        ${addNew ? `<button type="button" class="btn btn-outline-primary w-100 mb-2 pick-add"><i class="bi bi-plus-lg"></i>${esc(addNew.label)}</button>` : ''}
        ${noneLabel ? `<button type="button" class="list-row w-100 mb-2 pick-none"><i class="bi bi-dash-circle"></i><div class="main"><div class="title">${esc(noneLabel)}</div></div></button>` : ''}
        <div class="list-card pick-list"></div>`,
    });
    let items = [];
    const render = async () => {
      items = await search(m.$el.find('.pick-q').val().trim());
      m.$el.find('.pick-list').html(items.length ? items.map((it, i) => `
        <button type="button" class="list-row" data-i="${i}">
          <div class="main"><div class="title">${esc(it.title)}</div>${it.subtitle ? `<div class="sub">${esc(it.subtitle)}</div>` : ''}</div>
          ${it.right ? `<div class="end small">${esc(it.right)}</div>` : ''}</button>`).join('') : emptyState('No matches found', 'search'));
    };
    m.$el.on('input', '.pick-q', debounce(render, 120));
    m.$el.on('keydown', '.pick-q', (e) => { if (e.key === 'Enter' && items.length) { e.preventDefault(); result = items[0]; m.close(); } });
    m.$el.on('click', '.pick-list [data-i]', function () { result = items[+this.dataset.i]; m.close(); });
    m.$el.on('click', '.pick-none', () => { result = null; m.close(); });
    let adding = false;
    m.$el.on('click', '.pick-add', async () => {
      adding = true;
      m.close(); await m.closed;
      const created = await addNew.create();
      resolve(created ? { value: created, title: created.name || '' } : undefined);
    });
    m.$el.on('shown.bs.modal', () => m.$el.find('.pick-q').trigger('focus'));
    render();
    m.closed.then(() => { if (!adding) resolve(result); });
  });
}

// ---------- fragments ----------
export function emptyState(text, icon = 'inbox', action = '') {
  return `<div class="empty-state"><i class="bi bi-${icon}"></i><div>${esc(text)}</div>${action}</div>`;
}
export function errorState(err) {
  return `<div class="alert alert-danger m-3"><i class="bi bi-exclamation-octagon me-2"></i>${esc(err?.message || err)}</div>`;
}
export const spinner = (text = 'Loading…') => `<div class="text-center py-5 text-body-secondary"><div class="spinner-border spinner-border-sm me-2"></div>${esc(text)}</div>`;

let loadingCount = 0;
export function loading(on, text = 'Please wait…') {
  loadingCount = Math.max(0, loadingCount + (on ? 1 : -1));
  $('#loading-overlay').toggleClass('d-none', loadingCount === 0).find('.loading-text').text(text);
}
export async function withLoading(fn, text) {
  loading(true, text);
  try { return await fn(); } finally { loading(false); }
}

export function pageHeader(title, actions = '', back = null, sub = '') {
  return `<div class="page-header">
    ${back ? `<a href="${esc(back)}" class="btn btn-light btn-icon" aria-label="Back"><i class="bi bi-arrow-left"></i></a>` : ''}
    <div class="ph-title"><h1>${esc(title)}</h1>${sub ? `<div class="ph-sub">${esc(sub)}</div>` : ''}</div>
    <div class="ph-actions">${actions}</div></div>`;
}

export const options = (list, selected, valueKey = 'id', labelKey = 'name') =>
  list.map((o) => `<option value="${esc(o[valueKey])}" ${String(o[valueKey]) === String(selected) ? 'selected' : ''}>${esc(o[labelKey])}</option>`).join('');
export const simpleOptions = (list, selected) => list.map((o) => `<option value="${esc(o)}" ${String(o) === String(selected) ? 'selected' : ''}>${esc(o)}</option>`).join('');

// ---------- form building blocks ----------
export const field = (label, inner, { hint = '', cls = 'col-12' } = {}) =>
  `<div class="${cls}"><label class="form-label">${label}</label>${inner}${hint ? `<div class="form-text">${hint}</div>` : ''}</div>`;

export const input = (name, value = '', { type = 'text', ph = '', attrs = '', cls = '' } = {}) =>
  `<input name="${name}" type="${type}" class="form-control ${cls}" value="${esc(value)}" placeholder="${esc(ph)}" ${attrs}>`;

export const numInput = (name, value = '', { ph = '0', attrs = '', cls = '' } = {}) =>
  `<input name="${name}" class="form-control num-in ${cls}" inputmode="decimal" value="${value === 0 || value === '' || value == null ? '' : esc(value)}" placeholder="${esc(ph)}" autocomplete="off" ${attrs}>`;

// [−] [ 12 ] [+] counter with big touch targets. Click handling is global (installGlobals).
export function stepper(name, value = 0, { step = 1, min = 0, max = '', label = '', unit = '', big = false } = {}) {
  return `<div class="stepper ${big ? 'big' : ''}" data-step="${step}" data-min="${min}" data-max="${max}">
    ${label ? `<div class="stepper-label">${label}</div>` : ''}
    <div class="stepper-row"><button type="button" class="st-minus" aria-label="Less"><i class="bi bi-dash-lg"></i></button>
    <input name="${name}" class="st-input" inputmode="decimal" value="${value ? esc(value) : ''}" placeholder="0" autocomplete="off">
    <button type="button" class="st-plus" aria-label="More"><i class="bi bi-plus-lg"></i></button></div>${unit ? `<div class="stepper-unit">${unit}</div>` : ''}</div>`;
}

// Segmented radio buttons that work with FormData. options: [{ value, label, icon }]
export function seg(name, opts, value, { cls = '' } = {}) {
  return `<div class="seg ${cls}" role="radiogroup">${opts.map((o, i) => `<label class="seg-item"><input type="radio" name="${name}" value="${esc(o.value)}" ${String(o.value) === String(value) ? 'checked' : ''}>
    <span>${o.icon ? `<i class="bi bi-${o.icon}"></i>` : ''}${esc(o.label)}</span></label>`).join('')}</div>`;
}

export function installGlobals() {
  // Counters
  $(document).on('click', '.stepper .st-minus, .stepper .st-plus', function () {
    const $s = $(this).closest('.stepper'); const $i = $s.find('.st-input');
    const step = parseFloat($s.data('step')) || 1; const min = parseFloat($s.data('min')); const maxRaw = $s.data('max');
    let v = parseFloat(String($i.val()).replace(/,/g, '')) || 0;
    v += $(this).hasClass('st-plus') ? step : -step;
    v = Math.round(v * 1000) / 1000;
    if (!Number.isNaN(min)) v = Math.max(min, v);
    if (maxRaw !== '' && !Number.isNaN(parseFloat(maxRaw))) v = Math.min(parseFloat(maxRaw), v);
    $i.val(v === 0 ? '' : v).trigger('input').trigger('change');
    if (navigator.vibrate) navigator.vibrate(8);
  });
  // Numbers: select everything on focus so typing replaces the old value
  $(document).on('focus', '.num-in, .st-input', function () { const el = this; setTimeout(() => { try { el.select(); } catch { /* not selectable */ } }, 0); });
  // Keep numeric fields to digits, one dot
  $(document).on('input', '.num-in, .st-input', function () {
    const v = this.value; const c = v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
    if (c !== v) this.value = c;
  });
}

export const val = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };

export function beep() {
  try {
    const ctx = beep.ctx || (beep.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = 1100; g.gain.value = 0.06;
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.07);
  } catch { /* audio unavailable */ }
}
