// First-run onboarding (language → farm → PIN → sample data or empty) and sign-in.
import * as UI from '../core/ui.js';
import { esc } from '../core/utils.js';
import { getSettings, saveSettings, pref } from '../core/settings.js';
import { CITIES } from '../core/consts.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';

const $ = window.jQuery;

const logo = '<img class="auth-logo" src="icons/icon-192.png" alt="Poultry Munshi" width="84" height="84">';

async function finishSetup(f, pin, withDemo) {
  saveSettings({ business: { name: f.farm, owner: f.owner, phone: f.phone || '' }, city: f.city });
  await S.seedFarm({ farmName: f.farm });
  await Auth.createUser({ name: f.owner, role: 'owner', pin });
  const u = Auth.users()[0];
  await Auth.login(u.id, pin);
  if (withDemo) { const D = await import('../services/demo.js'); await D.loadDemo(); }
}

function stepsDots(n, of = 3) { return `<div class="steps">${Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>`; }

function renderOnboarding(el, onDone) {
  const state = { farm: '', owner: '', phone: '', city: getSettings().city };
  const $el = $(el);

  const stepLang = () => {
    $el.html(`<div class="auth-card">${logo}<h1>Poultry Munshi</h1><p class="lead">پولٹری منشی<br>Choose your language · اپنی زبان چنیں</p>
      <div class="lang-choice"><button data-l="ur" style="font-family:'Noto Nastaliq Urdu',serif">اردو</button><button data-l="en">English</button></div>
      <p class="text-center small text-body-secondary mb-0">You can change it any time · آپ کسی بھی وقت بدل سکتے ہیں</p></div>`);
    $el.find('[data-l]').on('click', function () {
      const l = this.dataset.l;
      pref.set('langChosen', true);
      if ((getSettings().language || 'en') === l) stepFarm();
      else { saveSettings({ language: l }); location.reload(); }
    });
  };

  const stepFarm = () => {
    $el.html(`<div class="auth-card">${stepsDots(1)}${logo}<h1>Your farm</h1><p class="lead">Tell us a little about your farm</p>
      <form class="row g-3" novalidate>
        ${UI.field('Farm name', UI.input('farm', state.farm, { ph: 'e.g. Hassan Poultry Farm', attrs: 'maxlength="60" required' }))}
        ${UI.field('Your name', UI.input('owner', state.owner, { ph: 'Owner name', attrs: 'maxlength="40" required' }))}
        ${UI.field('City (for market rates)', `<select name="city" class="form-select">${UI.simpleOptions(CITIES, state.city)}</select>`)}
        ${UI.field('Phone (optional)', UI.input('phone', state.phone, { type: 'tel', ph: '03xx xxxxxxx' }))}
        <div class="col-12 alert alert-danger py-2 small d-none err mb-0"></div>
        <div class="col-12"><button class="btn btn-primary btn-lg w-100">Next</button></div></form></div>`);
    $el.find('form').on('submit', (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.target).entries());
      if (!v.farm.trim() || !v.owner.trim()) { $el.find('.err').text('Please enter the farm name and your name.').removeClass('d-none'); return; }
      Object.assign(state, { farm: v.farm.trim(), owner: v.owner.trim(), phone: v.phone.trim(), city: v.city });
      stepPin();
    });
  };

  const stepPin = () => {
    $el.html(`<div class="auth-card">${stepsDots(2)}<h1>Protect with a PIN?</h1><p class="lead">A PIN keeps your money figures private on a shared phone.</p>
      <form class="row g-3" novalidate>
        ${UI.field('PIN (4 to 6 digits)', '<input name="pin" type="password" inputmode="numeric" maxlength="6" class="form-control pin-input" autocomplete="new-password" placeholder="••••">', { hint: 'You can skip this and add a PIN later in Settings.' })}
        <div class="col-12 alert alert-danger py-2 small d-none err mb-0"></div>
        <div class="col-12"><button class="btn btn-primary btn-lg w-100">Next</button></div>
        <div class="col-12"><button type="button" class="btn btn-light w-100 skip">Skip, no PIN</button></div></form></div>`);
    const go = (pin) => stepData(pin);
    $el.find('.skip').on('click', () => go(''));
    $el.find('form').on('submit', (e) => {
      e.preventDefault();
      const pin = String(new FormData(e.target).get('pin') || '');
      if (!/^\d{4,6}$/.test(pin)) { $el.find('.err').text('Enter 4 to 6 digits, or press Skip.').removeClass('d-none'); return; }
      go(pin);
    });
  };

  const stepData = (pin) => {
    $el.html(`<div class="auth-card">${stepsDots(3)}<h1>Ready to start</h1><p class="lead">How do you want to begin?</p>
      <div class="d-grid gap-3">
        <button class="btn btn-primary btn-lg" data-d="0"><i class="bi bi-plus-circle"></i>Start with my own farm</button>
        <button class="btn btn-light btn-lg" data-d="1"><i class="bi bi-magic"></i>Try with sample data</button></div>
      <p class="text-center small text-body-secondary mt-3 mb-0">Sample data is a pretend farm so you can look around. You can remove it from Settings in one tap.</p></div>`);
    $el.find('[data-d]').on('click', async function () {
      const withDemo = this.dataset.d === '1';
      $el.find('button').prop('disabled', true);
      try { await finishSetup(state, pin, withDemo); await onDone(); } catch (e) { UI.toastError(e); $el.find('button').prop('disabled', false); }
    });
  };

  if (pref.get('langChosen')) stepFarm(); else stepLang();
}

function renderSignIn(el, onDone) {
  const $el = $(el);
  const users = Auth.users();
  let sel = users.length === 1 ? users[0] : null;
  const draw = () => {
    $el.html(`<div class="auth-card">${logo}<h1>${esc(getSettings().business.name || 'Poultry Munshi')}</h1><p class="lead">Who is using the app?</p>
      <div class="user-pick">${users.map((u) => `<button type="button" data-id="${esc(u.id)}" class="${sel?.id === u.id ? 'sel' : ''}"><span class="ico"><i class="bi bi-person"></i></span><span>${esc(u.name)}<small>${esc(Auth.ROLES[u.role])}${u.hasPin ? '' : ' · no PIN'}</small></span></button>`).join('')}</div>
      <form novalidate>${sel?.hasPin ? `<input name="pin" type="password" inputmode="numeric" maxlength="6" class="form-control pin-input mb-3" autocomplete="current-password" placeholder="••••" autofocus>` : ''}
        <div class="alert alert-danger py-2 small d-none err"></div>
        <button class="btn btn-primary btn-lg w-100" ${sel ? '' : 'disabled'}><i class="bi bi-box-arrow-in-right"></i>Open</button></form>
      <div class="text-center mt-3"><button class="btn btn-link btn-sm" id="auth-lang">${getSettings().language === 'ur' ? 'English' : 'اردو'}</button></div></div>`);
    $el.find('[data-id]').on('click', function () { sel = users.find((u) => u.id === this.dataset.id); draw(); });
    $el.find('#auth-lang').on('click', () => { saveSettings({ language: getSettings().language === 'ur' ? 'en' : 'ur' }); location.reload(); });
    $el.find('form').on('submit', async (e) => {
      e.preventDefault();
      if (!sel) return;
      try {
        await Auth.login(sel.id, new FormData(e.target).get('pin') || '');
        if (!S.farms().length) await S.seedFarm({ farmName: getSettings().business.name });
        await onDone();
      } catch (err) {
        $el.find('.err').text(err.message).removeClass('d-none');
        $el.find('.pin-input').val('').trigger('focus');
      }
    });
    if (sel?.hasPin) setTimeout(() => $el.find('.pin-input').trigger('focus'), 50);
  };
  draw();
}

export default {
  async render(el, { onDone }) {
    if (Auth.hasUsers()) renderSignIn(el, onDone); else renderOnboarding(el, onDone);
  },
};
