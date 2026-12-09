// Application bootstrap: service worker, database, sign-in gate, navigation and routing.
import { CONFIG } from './config.js';
import { applyTheme, getSettings, saveSettings } from './core/settings.js';
import { initLang } from './core/lang.js';
import * as UI from './core/ui.js';
import { esc } from './core/utils.js';
import { openDB } from './db/idb.js';
import * as Auth from './services/auth.js';
import * as S from './services/store.js';
import * as Calc from './services/calc.js';

const $ = window.jQuery;

// Route table: name → [loader, title, permission (or any-of list) | null, icon, menu section]
const ROUTES = {
  home: [() => import('./modules/home.js'), 'Home', null, 'house-door', 'Farm'],
  ask: [() => import('./modules/copilot.js'), 'Ask Munshi', 'flock.view', 'chat-heart', 'Farm'],
  daily: [() => import('./modules/daily.js'), 'Daily log', ['daily.edit', 'daily.view'], 'journal-check', 'Farm'],
  flocks: [() => import('./modules/flocks.js'), 'Flocks', 'flock.view', 'egg-fried', 'Farm'],
  health: [() => import('./modules/health.js'), 'Health & vaccines', 'flock.view', 'shield-plus', 'Farm'],
  stock: [() => import('./modules/stock.js'), 'Feed & stock', 'stock.view', 'basket2', 'Farm'],
  money: [() => import('./modules/money.js'), 'Money', 'money.view', 'cash-stack', 'Money'],
  parties: [() => import('./modules/parties.js'), 'Parties', ['party.view', 'money.view'], 'people', 'Money'],
  accounts: [() => import('./modules/accounts.js'), 'Cash & banks', 'money.view', 'bank', 'Money'],
  partners: [() => import('./modules/partners.js'), 'Partners', 'partner.view', 'person-heart', 'Money'],
  team: [() => import('./modules/team.js'), 'Team & salary', ['team.view', 'attendance.edit'], 'person-badge', 'Team'],
  assets: [() => import('./modules/assets.js'), 'Assets', 'money.view', 'tools', 'Team'],
  rates: [() => import('./modules/rates.js'), 'Market rates', null, 'graph-up-arrow', 'Insights'],
  reports: [() => import('./modules/reports.js'), 'Reports', 'report.view', 'bar-chart-line', 'Insights'],
  more: [() => import('./modules/more.js'), 'More', null, 'grid', null],
  settings: [() => import('./modules/settings.js'), 'Settings', null, 'gear', 'Admin'],
  backup: [() => import('./modules/backup.js'), 'Backup & restore', 'backup', 'cloud-arrow-down', 'Admin'],
};
export const routeInfo = ROUTES;
const allowed = (perm) => !perm || (Array.isArray(perm) ? perm.some(Auth.can) : Auth.can(perm));
export const canOpen = (name) => !!ROUTES[name] && allowed(ROUTES[name][2]);

let currentModule = null; let currentCtx = null; let routeToken = 0; let deferredInstall = null;

function showView(name) {
  $('#splash').addClass('d-none');
  $('#view-auth').toggleClass('d-none', name !== 'auth');
  $('#view-app').toggleClass('d-none', name !== 'app');
}
function fatal(msg) {
  console.error('FATAL:', msg);
  $('#splash-error').text(msg);
  $('#splash .spinner-border').addClass('d-none');
}

// ---------- service worker & install ----------
function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  // While developing on this computer the offline cache would hide edits, so it is only used with ?sw=1.
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !location.search.includes('sw=1')) {
    navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())); caches?.keys().then((ks) => ks.forEach((k) => caches.delete(k)));
    return;
  }
  navigator.serviceWorker.register('service-worker.js').then((reg) => {
    const promptUpdate = (w) => {
      const $t = $(`<div class="toast show text-bg-dark border-0" role="alert"><div class="d-flex align-items-center p-2 gap-2">
        <div class="toast-body py-1">A new version is available.</div><button class="btn btn-sm btn-primary ms-auto">Update</button></div></div>`);
      $t.find('button').on('click', () => w.postMessage({ type: 'SKIP_WAITING' }));
      $('#toast-container').append($t);
    };
    if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(w); });
    });
    setInterval(() => navigator.onLine && reg.update().catch(() => {}), 60 * 60 * 1000);
  }).catch((e) => console.warn('Service worker registration failed:', e));
  const hadController = !!navigator.serviceWorker.controller; let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } });
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
window.addEventListener('appinstalled', () => { deferredInstall = null; UI.toast('App installed'); });
export const canInstall = () => !!deferredInstall;
export async function promptInstall() {
  if (!deferredInstall) return false;
  deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; return true;
}

function renderConn() { $('#conn-dot').toggleClass('off', !navigator.onLine).attr('title', navigator.onLine ? 'Online' : 'Offline'); }
window.addEventListener('online', renderConn); window.addEventListener('offline', renderConn);

// ---------- navigation ----------
function buildMenu() {
  let html = ''; let section = '';
  for (const [name, [, title, perm, icon, sec]] of Object.entries(ROUTES)) {
    if (!sec || !allowed(perm)) continue;
    if (sec !== section) { section = sec; html += `<div class="nav-section">${esc(sec)}</div>`; }
    html += `<a class="nav-link" href="#/${name}" data-route="${name}"><i class="bi bi-${icon}"></i><span class="nav-text">${esc(title)}</span></a>`;
  }
  $('#sidebar .nav-menu').html(html);
  const lang = getSettings().language || 'en';
  $('#lang-label').text(lang === 'en' ? 'اردو' : 'EN');
  $('#bottom-nav [data-route="daily"]').toggleClass('d-none', !canOpen('daily'));
  $('#bottom-nav [data-route="flocks"]').toggleClass('d-none', !canOpen('flocks'));
  renderFarmChip(); renderBadge();
}

function renderFarmChip() {
  const farms = S.farms(); const a = S.activeFarmId();
  $('#farm-chip').toggleClass('d-none', farms.length < 2);
  if (farms.length >= 2) $('#farm-chip span').text(a === 'all' ? 'All farms' : S.get('farms', a)?.name || '');
}
function renderBadge() {
  $('#bottom-nav .nav-badge').remove();
  if (!Auth.user()) return;
  const n = Calc.attention().filter((x) => x.level !== 'info').length;
  if (n) $('#bottom-nav [data-route="home"]').append(`<span class="nav-badge">${n > 9 ? '9+' : n}</span>`);
}

export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs = ''] = raw.split('?');
  const parts = (path || 'home').split('/').filter(Boolean).map(decodeURIComponent);
  return { parts, query: Object.fromEntries(new URLSearchParams(qs)) };
}

async function route(opts = {}) {
  if (!Auth.user()) return;
  const token = ++routeToken;
  if (!opts.keepScroll) { const bar = document.getElementById('route-bar'); if (bar) { bar.classList.remove('run'); void bar.offsetWidth; bar.classList.add('run'); } }
  const { parts, query } = parseHash();
  const name = ROUTES[parts[0]] ? parts[0] : 'home';
  const [loader, title, perm] = ROUTES[name];
  const scrollY = window.scrollY;
  try { currentModule?.destroy?.(); } catch (e) { console.warn(e); }
  currentModule = null;
  $('.nav-menu .nav-link, #bottom-nav a').removeClass('active');
  $(`.nav-menu [data-route="${name}"], #bottom-nav [data-route="${name}"]`).addClass('active');
  if (['health', 'stock'].includes(name)) $('#bottom-nav [data-route="more"]').addClass('active');
  const $c = $('#content').off();
  $('#topbar-title').text(title);
  if (!allowed(perm)) { $c.html(UI.emptyState('You do not have permission to open this page.', 'shield-lock')); return; }
  if (!opts.keepScroll) $c.html(UI.spinner());
  try {
    const mod = (await loader()).default;
    if (token !== routeToken) return;
    currentModule = mod;
    currentCtx = { route: name, params: parts.slice(1), query, setTitle: (t) => $('#topbar-title').text(t) };
    await mod.render($c[0], currentCtx);
    window.scrollTo(0, opts.keepScroll ? scrollY : 0);
    renderBadge();
  } catch (e) {
    console.error(e);
    if (token === routeToken) $c.html(UI.errorState(e));
  }
}

// Re-draw list pages when data changes (pages with `live: false` keep what the user is typing).
let refreshTimer = null;
document.addEventListener('data:changed', () => {
  if (!Auth.user()) return;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    renderFarmChip(); renderBadge();
    if (currentModule && currentModule.live !== false) route({ keepScroll: true });
  }, 60);
});

// ---------- quick add ----------
export async function openQuickAdd() {
  const tile = (icon, label, color, action) => `<button type="button" class="qa" data-q="${action}"><span class="ico ${color}"><i class="bi bi-${icon}"></i></span>${esc(label)}</button>`;
  const flocks = Calc.activeFlocks();
  const items = [
    Auth.can('daily.edit') && flocks.length && tile('journal-check', "Today's log", '', 'daily'),
    Auth.can('sale.add') && tile('cash-coin', 'Sell', 'g', 'sale'),
    Auth.can('purchase.add') && tile('cart-plus', 'Buy', 'b', 'purchase'),
    Auth.can('expense.add') && tile('receipt', 'Expense', 'r', 'expense'),
    Auth.can('cash.add') && tile('box-arrow-in-down', 'Cash received', 'g', 'receive'),
    Auth.can('cash.add') && tile('box-arrow-up', 'Cash paid', 'r', 'pay'),
    Auth.can('flock.edit') && tile('egg-fried', 'Start flock', 'y', 'flock'),
    Auth.can('health.edit') && tile('shield-check', 'Vaccine done', 't', 'health'),
    Auth.can('rates.edit') && tile('graph-up-arrow', "Today's rates", 'p', 'rates'),
  ].filter(Boolean);
  const m = UI.modal({ title: 'What do you want to add?', fullscreenMobile: false, cls: 'sheet', body: `<div class="qa-grid" style="grid-template-columns:repeat(3,1fr);margin:0">${items.join('')}</div>` });
  m.$el.on('click', '[data-q]', async function () {
    const q = this.dataset.q; m.close(); await m.closed;
    try {
      if (q === 'daily') location.hash = '#/daily';
      else if (q === 'health') location.hash = '#/health';
      else if (q === 'flock') (await import('./modules/flocks.js')).startFlock();
      else if (q === 'rates') (await import('./modules/rates.js')).rateForm();
      else {
        const M = await import('./modules/money.js');
        if (q === 'sale') M.saleForm(); else if (q === 'purchase') M.purchasePicker(); else if (q === 'expense') M.expenseForm(); else M.cashForm(q);
      }
    } catch (e) { UI.toastError(e); }
  });
}

// ---------- account / farm / language ----------
async function openAccountMenu() {
  const u = Auth.user();
  const items = [
    { icon: 'gear', label: 'Settings', onClick: () => { location.hash = '#/settings'; } },
    Auth.can('backup') && { icon: 'cloud-arrow-down', label: 'Backup & restore', onClick: () => { location.hash = '#/backup'; } },
    canInstall() && { icon: 'download', label: 'Install app on this phone', onClick: promptInstall },
    { icon: 'arrow-left-right', label: 'Switch user / lock', sub: 'Needs a PIN to come back', onClick: () => doLogout() },
    { icon: 'box-arrow-right', label: 'Sign out of account', sub: `${Auth.account()?.username || ''} · needs internet to sign in again`, onClick: () => doLogout(true) },
  ];
  await UI.actionSheet(`${u.name} · ${Auth.ROLES[u.role]}`, items);
}
async function openFarmMenu() {
  const items = [{ icon: 'house-door', label: 'All farms', onClick: () => S.setActiveFarm('all') },
    ...S.farms().map((f) => ({ icon: 'geo-alt', label: f.name, onClick: () => S.setActiveFarm(f.id) }))];
  await UI.actionSheet('Choose farm', items);
}
function doLogout(fullSignOut = false, notice = '') {
  try { currentModule?.destroy?.(); } catch { /* ignore */ }
  currentModule = null;
  if (fullSignOut) Auth.signOutAccount(); else Auth.logout();
  $('#content').empty();
  showAuth(notice);
}
// The account session ends on the day the server said. Check on start, every minute, and on every screen change.
function checkAccountExpiry() {
  if (Auth.user() && !Auth.hasAccount()) doLogout(true, 'Your sign-in has expired. Connect to the internet and sign in again.');
}
setInterval(checkAccountExpiry, 60000);
export function toggleLanguage() {
  saveSettings({ language: (getSettings().language || 'en') === 'en' ? 'ur' : 'en' });
  location.reload();
}

// ---------- start-up ----------
async function startApp() {
  buildMenu();
  showView('app');
  renderConn();
  if (navigator.storage?.persist) navigator.storage.persisted().then((p) => { if (!p) navigator.storage.persist().catch(() => {}); });
  if (!location.hash || location.hash === '#') location.hash = '#/home';
  route();
}

async function showAuth(notice = '') {
  showView('auth');
  const W = await import('./modules/welcome.js');
  await W.default.render(document.getElementById('view-auth'), { onDone: startApp, notice });
}

$(document).on('click', '[data-action="quick-add"]', (e) => { e.preventDefault(); openQuickAdd(); });
$('#lang-toggle').on('click', toggleLanguage);
$('#account-btn').on('click', openAccountMenu);
$('#farm-chip').on('click', openFarmMenu);
window.addEventListener('hashchange', () => { checkAccountExpiry(); route(); });
document.addEventListener('settings:changed', () => { applyTheme(); if (Auth.user()) buildMenu(); });
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

(async function boot() {
  try {
    applyTheme();
    initLang();
    UI.installGlobals();
    registerSW();
    if (!window.jQuery || !window.bootstrap) return fatal('Required libraries failed to load. Connect to the internet once so the app can be saved for offline use.');
    try { await openDB(); await S.load(); } catch (e) { return fatal('Could not open the local database: ' + (e.message || e)); }
    if (Auth.hasAccount() && Auth.restoreSession() && S.farms().length) await startApp();
    else showAuth(Auth.accountExpired() ? 'Your sign-in has expired. Connect to the internet and sign in again.' : '');
  } catch (e) {
    console.error('Boot error:', e);
    fatal('Failed to start app: ' + (e.message || e));
  }
})();

export { CONFIG };
