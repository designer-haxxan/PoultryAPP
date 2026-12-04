// Settings: each row opens a small form. Nothing here is hidden behind menus or jargon.
import * as UI from '../core/ui.js';
import { esc, clean, lc, fmtNum } from '../core/utils.js';
import { CONFIG } from '../config.js';
import { getSettings, saveSettings, pref } from '../core/settings.js';
import { CITIES } from '../core/consts.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import { editHouse } from './flocks.js';

const $ = window.jQuery;
const FCR_HELP = { standing: 'Counts birds still in the shed at their latest weight, so FCR is useful while the flock is running.', sold: 'Counts only birds already sold. Gives the final FCR after selling.' };

// A modal that stays open and redraws itself after each change.
function livePanel(title, draw, bind) {
  const m = UI.modal({ title, size: 'md', body: '<div class="panel"></div>' });
  const render = () => m.$el.find('.panel').html(draw());
  render();
  const on = () => { if (m.$el.length && document.body.contains(m.$el[0])) render(); };
  document.addEventListener('data:changed', on); document.addEventListener('settings:changed', on);
  m.closed.then(() => { document.removeEventListener('data:changed', on); document.removeEventListener('settings:changed', on); });
  bind(m);
  return m;
}

// ---------- editors ----------
const profileForm = () => { const s = getSettings(); return UI.formModal({
  title: 'Farm profile', submitLabel: 'Save',
  body: `<div class="row g-3">${UI.field('Farm / business name', UI.input('name', s.business.name, { attrs: 'maxlength="60"' }))}${UI.field('Owner name', UI.input('owner', s.business.owner), { cls: 'col-6' })}${UI.field('Phone', UI.input('phone', s.business.phone, { type: 'tel' }), { cls: 'col-6' })}
    ${UI.field('Address (printed on reports)', UI.input('address', s.business.address))}${UI.field('City (for market rates)', `<select name="city" class="form-select">${UI.simpleOptions(CITIES, s.city)}</select>`)}</div>`,
  onSubmit: async (v) => { if (!clean(v.name, 60)) throw new Error('Enter the farm name.'); saveSettings({ business: { name: clean(v.name, 60), owner: clean(v.owner, 40), phone: clean(v.phone, 30), address: clean(v.address, 120) }, city: v.city }); return true; },
}); };

const defaultsForm = () => { const s = getSettings(); return UI.formModal({
  title: 'Farm defaults', submitLabel: 'Save', size: 'lg',
  body: `<div class="row g-3">
    ${UI.field('Daily log', UI.seg('logTimes', [{ value: 'twice', label: 'Morning and evening' }, { value: 'once', label: 'Once a day' }], s.logTimes))}
    ${UI.field('FCR counts', UI.seg('fcrMode', [{ value: 'standing', label: 'Sold + in shed' }, { value: 'sold', label: 'Sold only' }], s.fcrMode), { hint: `<span class="fcr-help">${esc(FCR_HELP[s.fcrMode])}</span>` })}
    ${UI.field('Brooder heating', UI.seg('brooderFuel', [{ value: 'diesel', label: 'Diesel' }, { value: 'gas', label: 'Gas' }, { value: 'none', label: 'None' }], s.brooderFuel))}
    ${UI.field('Feed bag size (kg)', UI.numInput('feedBagKg', s.feedBagKg), { cls: 'col-6' })}${UI.field('Free chicks (%)', UI.numInput('freeChickPct', s.freeChickPct), { cls: 'col-6', hint: 'Hatcheries usually add a few extra chicks.' })}
    ${UI.field('Target broiler weight (g)', UI.numInput('goalWeight', s.goalWeight), { cls: 'col-6' })}${UI.field('Planned broiler days', UI.numInput('cycleDays', s.cycleDays), { cls: 'col-6' })}</div>`,
  onShown($el) { $el.on('change', '[name=fcrMode]', function () { $el.find('.fcr-help').text(FCR_HELP[this.value]); }); },
  onSubmit: async (v) => {
    const bag = UI.val(v.feedBagKg); const goal = UI.val(v.goalWeight); const cyc = UI.val(v.cycleDays);
    if (bag < 5 || bag > 100) throw new Error('Feed bag size should be between 5 and 100 kg.');
    if (goal < 500 || goal > 5000) throw new Error('Target weight should be in grams, for example 2200.');
    if (cyc < 20 || cyc > 70) throw new Error('Planned days should be between 20 and 70.');
    saveSettings({ logTimes: v.logTimes, fcrMode: v.fcrMode, brooderFuel: v.brooderFuel, feedBagKg: bag, freeChickPct: Math.max(0, UI.val(v.freeChickPct)), goalWeight: goal, cycleDays: cyc });
    return true;
  },
}); };

const LISTS = [['expenseCats', 'Expense types', 'Salary and Other stay available.'], ['assetTypes', 'Asset types', ''], ['feedCompanies', 'Feed companies', 'Shown when you buy feed.'], ['saleCats', 'Other sale types', 'For things you sell besides birds and eggs.'], ['purchaseCats', 'Other purchase types', '']];
function listEditor(key, title, hint) {
  livePanel(title, () => { const items = getSettings()[key];
    return `${hint ? `<div class="small text-muted-2 mb-2">${esc(hint)}</div>` : ''}<div class="list-card mb-3">${items.map((x, i) => `<div class="list-row"><div class="main"><div class="title">${esc(x)}</div></div>${['Salary', 'Other'].includes(x) && key === 'expenseCats' ? '' : `<button class="btn btn-sm btn-light btn-icon rm" data-i="${i}" aria-label="Remove"><i class="bi bi-x-lg"></i></button>`}</div>`).join('') || '<div class="p-3 text-muted-2 small">Empty</div>'}</div>
      <div class="input-group"><input class="form-control new-item" maxlength="40" placeholder="Add new…"><button class="btn btn-primary add"><i class="bi bi-plus-lg"></i></button></div>`; },
  (m) => {
    const add = () => { const $i = m.$el.find('.new-item'); const v = clean($i.val(), 40); if (!v) return; const cur = getSettings()[key]; if (cur.some((x) => lc(x) === lc(v))) return UI.toast('Already in the list', 'info'); saveSettings({ [key]: [...cur, v] }); };
    m.$el.on('click', '.add', add); m.$el.on('keydown', '.new-item', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    m.$el.on('click', '.rm', function () { saveSettings({ [key]: getSettings()[key].filter((_, i) => i !== +this.dataset.i) }); });
  });
}

function farmsPanel() {
  livePanel('Farms and houses', () => `<div class="small text-muted-2 mb-2">A house is a shed. Add a second farm only if you run separate sites.</div>
    ${S.farms().map((f) => `<h2 class="sec-title"><i class="bi bi-geo-alt"></i>${esc(f.name)}<button class="btn btn-sm btn-light ms-auto ren" data-id="${esc(f.id)}"><i class="bi bi-pencil"></i></button></h2>
      <div class="list-card mb-2">${S.all('houses').filter((h) => h.farmId === f.id).map((h) => `<div class="list-row"><span class="ico y"><i class="bi bi-house"></i></span><div class="main"><div class="title">${esc(h.name)}</div><div class="sub">${h.capacity ? `${fmtNum(h.capacity)} birds` : 'Capacity not set'}</div></div>
        <button class="btn btn-sm btn-light btn-icon eh" data-id="${esc(h.id)}"><i class="bi bi-pencil"></i></button><button class="btn btn-sm btn-light btn-icon dh ms-1" data-id="${esc(h.id)}"><i class="bi bi-trash"></i></button></div>`).join('')}
        <button class="list-row ah" data-f="${esc(f.id)}"><span class="ico g"><i class="bi bi-plus-lg"></i></span><div class="main"><div class="title">Add a house</div></div></button></div>`).join('')}
    <button class="btn btn-light w-100 mt-3 af"><i class="bi bi-plus-lg"></i>Add another farm</button>`,
  (m) => {
    m.$el.on('click', '.eh', function () { editHouse(S.get('houses', this.dataset.id)); });
    m.$el.on('click', '.ah', async function () { const h = await editHouse(); if (h && h.farmId !== this.dataset.f) await S.save('houses', { ...h, farmId: this.dataset.f }); });
    m.$el.on('click', '.dh', async function () { if (await UI.confirmDialog('Delete this house?', { okLabel: 'Delete', okClass: 'btn-danger' })) { try { await S.removeHouse(this.dataset.id); } catch (e) { UI.toastError(e); } } });
    m.$el.on('click', '.ren', function () { const f = S.get('farms', this.dataset.id); UI.formModal({ title: 'Rename farm', body: UI.field('Farm name', UI.input('name', f.name)), onSubmit: async (v) => { if (!clean(v.name, 60)) throw new Error('Enter a name.'); return S.save('farms', { ...f, name: clean(v.name, 60) }); } }); });
    m.$el.on('click', '.af', () => UI.formModal({ title: 'New farm', body: UI.field('Farm name', UI.input('name', '', { ph: 'e.g. Second site' })), onSubmit: async (v) => {
      const name = clean(v.name, 60); if (!name) throw new Error('Enter a name.');
      const farm = S.stamp('farms', { name }); await S.batch([{ store: 'farms', put: farm }, { store: 'houses', put: S.stamp('houses', { name: 'House 1', farmId: farm.id, capacity: 0 }) }]); return true; } }));
  });
}

function teamPanel() {
  livePanel('Team access', () => `<div class="small text-muted-2 mb-2">Everyone who uses this phone signs in with their name and PIN. Each role sees only what it needs.</div>
    <div class="list-card mb-3">${Auth.users().map((u) => `<div class="list-row" data-id="${esc(u.id)}"><span class="ico p"><i class="bi bi-person"></i></span><div class="main"><div class="title">${esc(u.name)}${u.id === Auth.user()?.id ? ' <span class="pill pill-main">You</span>' : ''}</div><div class="sub">${esc(Auth.ROLES[u.role])}${u.hasPin ? '' : ' · no PIN'}</div></div><button class="btn btn-sm btn-light btn-icon um"><i class="bi bi-three-dots-vertical"></i></button></div>`).join('')}</div>
    <button class="btn btn-primary w-100 au"><i class="bi bi-person-plus"></i>Add a person</button>
    <div class="small text-muted-2 mt-3">${Object.entries(Auth.ROLE_INFO).map(([k, t]) => `<div class="mb-1"><b>${esc(Auth.ROLES[k])}:</b> ${esc(t)}</div>`).join('')}</div>
    <div class="alert alert-warning small mt-3 mb-0">A PIN keeps casual eyes away on a shared phone. It is not strong protection, so do not give the phone to someone you do not trust with your data.</div>`,
  (m) => {
    m.$el.on('click', '.au', () => UI.formModal({ title: 'Add a person', submitLabel: 'Add',
      body: `<div class="row g-3">${UI.field('Name', UI.input('name', ''))}${UI.field('Role', `<select name="role" class="form-select">${Object.entries(Auth.ROLES).filter(([k]) => k !== 'owner').map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}<option value="owner">${esc(Auth.ROLES.owner)}</option></select>`)}
        ${UI.field('PIN (4 to 6 digits)', '<input name="pin" type="password" inputmode="numeric" maxlength="6" class="form-control pin-input" autocomplete="new-password">')}</div>`,
      onSubmit: async (v) => { await Auth.createUser({ name: v.name, role: v.role, pin: String(v.pin || '') }); document.dispatchEvent(new CustomEvent('settings:changed')); return true; } }));
    m.$el.on('click', '.um', function () {
      const id = $(this).closest('[data-id]').data('id'); const u = Auth.users().find((x) => x.id === id);
      UI.actionSheet(u.name, [
        { icon: 'key', label: u.hasPin ? 'Change PIN' : 'Set a PIN', onClick: () => UI.formModal({ title: `PIN for ${u.name}`, body: UI.field('New PIN (4 to 6 digits)', '<input name="pin" type="password" inputmode="numeric" maxlength="6" class="form-control pin-input" autocomplete="new-password">'), onSubmit: async (v) => { await Auth.changePin(id, String(v.pin || '')); document.dispatchEvent(new CustomEvent('settings:changed')); return true; } }) },
        { icon: 'person-gear', label: 'Change role', onClick: () => UI.formModal({ title: `Role of ${u.name}`, body: UI.field('Role', `<select name="role" class="form-select">${Object.entries(Auth.ROLES).map(([k, l]) => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`), onSubmit: async (v) => { Auth.setRole(id, v.role); document.dispatchEvent(new CustomEvent('settings:changed')); return true; } }) },
        { icon: 'trash', label: 'Remove', danger: true, onClick: async () => { if (await UI.confirmDialog(`Remove ${u.name}?`, { okLabel: 'Remove', okClass: 'btn-danger' })) { try { Auth.removeUser(id); document.dispatchEvent(new CustomEvent('settings:changed')); } catch (e) { UI.toastError(e); } } } },
      ]);
    });
  });
}

const lookForm = () => { const s = getSettings(); return UI.formModal({
  title: 'Language and look', submitLabel: 'Save',
  body: `<div class="row g-3">${UI.field('Language', UI.seg('language', [{ value: 'en', label: 'English' }, { value: 'ur', label: 'اردو' }], s.language))}${UI.field('Colours', UI.seg('theme', [{ value: 'auto', label: 'Automatic' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }], s.theme))}</div>`,
  onSubmit: async (v) => { const lang = v.language !== s.language; saveSettings({ language: v.language, theme: v.theme }); if (lang) location.reload(); return true; },
}); };

const whatsappForm = () => { const s = getSettings(); return UI.formModal({
  title: 'WhatsApp sharing', submitLabel: 'Save',
  body: `<div class="row g-3"><div class="col-12 small text-muted-2">Bills and balances open in WhatsApp with the message ready. You press send yourself.</div>${UI.field('Country code', UI.input('cc', s.whatsapp.countryCode, { attrs: 'inputmode="numeric" maxlength="4"' }), { hint: '92 for Pakistan. A number like 0300 1234567 becomes 92 300 1234567.' })}</div>`,
  onSubmit: async (v) => { const cc = String(v.cc || '').replace(/\D/g, ''); if (!cc) throw new Error('Enter the country code, for example 92.'); saveSettings({ whatsapp: { ...s.whatsapp, countryCode: cc } }); return true; },
}); };

async function demoRow() {
  const D = await import('../services/demo.js');
  const empty = !S.all('flocks').length && !S.all('txns').length;
  if (pref.get('demo')) {
    if (await UI.confirmDialog('This erases all farm records on this phone (including anything you added after loading the sample data) and gives you a clean farm. Your team and settings stay.', { title: 'Remove sample data?', okLabel: 'Remove', okClass: 'btn-danger' })) { await UI.withLoading(() => D.clearDemo(), 'Cleaning…'); UI.toast('Sample data removed'); }
  } else if (empty) { await UI.withLoading(() => D.loadDemo(), 'Loading…'); UI.toast('Sample farm loaded'); } else UI.toast('Sample data can only be added to an empty farm.', 'info');
}

let onChange = null;
const stop = () => { if (onChange) { document.removeEventListener('settings:changed', onChange); document.removeEventListener('data:changed', onChange); onChange = null; } };

export default {
  live: false,
  destroy: stop,
  async render(el) {
    const $el = $(el); const owner = Auth.can('*');
    const row = (id, icon, color, title, sub) => `<button type="button" class="list-row" data-a="${id}"><span class="ico ${color}"><i class="bi bi-${icon}"></i></span><div class="main"><div class="title">${esc(title)}</div><div class="sub">${esc(sub)}</div></div><i class="bi bi-chevron-right text-muted-2"></i></button>`;
    const draw = () => { const s = getSettings(); const demo = pref.get('demo');
    $el.html(`${UI.pageHeader('Settings')}
      <div class="list-card mb-3">${row('look', 'translate', 'b', 'Language and look', `${s.language === 'ur' ? 'اردو' : 'English'} · ${s.theme}`)}${owner ? row('profile', 'shop', 'y', 'Farm profile', `${s.business.name} · ${s.city}`) : ''}
        ${owner ? row('defaults', 'sliders', 'g', 'Farm defaults', `${s.logTimes === 'once' ? 'Log once a day' : 'Log morning and evening'} · ${s.feedBagKg} kg bag · ${fmtNum(s.goalWeight)} g in ${s.cycleDays} days`) : ''}</div>
      ${owner ? `<div class="list-card mb-3">${row('farms', 'houses', 'p', 'Farms and houses', `${S.farms().length} farm(s) · ${S.all('houses').length} house(s)`)}${row('team', 'people', 't', 'Team access', `${Auth.users().length} person(s) can sign in`)}
        ${LISTS.map(([k, t]) => row('list:' + k, 'list-ul', 'r', t, `${s[k].length} item(s)`)).join('')}${row('wa', 'whatsapp', 'g', 'WhatsApp sharing', `Country code +${s.whatsapp.countryCode}`)}</div>
      <div class="list-card mb-3">${row('demo', 'magic', 'y', demo ? 'Remove sample data' : 'Load sample farm', demo ? 'Erase the pretend farm and start clean' : 'A pretend farm so you can look around (empty farms only)')}
        ${row('backup', 'cloud-arrow-down', 'b', 'Backup and restore', 'Save or restore your data')}</div>` : ''}
      <div class="text-center small text-muted-2 mb-4">${esc(CONFIG.APP_NAME)} ${esc(CONFIG.APP_VERSION)}</div>`); };
    draw();
    stop(); onChange = () => draw(); document.addEventListener('settings:changed', onChange); document.addEventListener('data:changed', onChange);
    $el.on('click', '[data-a]', async function () {
      const a = this.dataset.a;
      try {
        if (a === 'look') await lookForm(); else if (a === 'profile') await profileForm(); else if (a === 'defaults') await defaultsForm(); else if (a === 'farms') farmsPanel(); else if (a === 'team') teamPanel();
        else if (a === 'wa') await whatsappForm(); else if (a === 'demo') await demoRow(); else if (a === 'backup') location.hash = '#/backup';
        else if (a.startsWith('list:')) { const k = a.slice(5); const [, t, h] = LISTS.find((x) => x[0] === k); listEditor(k, t, h); }
      } catch (e) { UI.toastError(e); }
    });
  },
};
