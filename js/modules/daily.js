// Daily log: one card per running flock for the chosen day. Built for fast entry with big +/- counters.
import * as UI from '../core/ui.js';
import { esc, today, addDays, daysBetween, clean, fmtDate, fmtDay, fmtWeekday, fmtNum, fmtDec, fmtPct, monthKey, daysInMonth, dateLocale } from '../core/utils.js';
import { getSettings } from '../core/settings.js';
import { EGG_FIELDS, MORTALITY, goalAt } from '../core/consts.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';

const $ = window.jQuery;
const MED_UNITS = ['pcs', 'bottle', 'vial', 'pack', 'kg', 'litre', 'dose'];

// Flocks that were alive on a given day (placed on/before it, not yet closed).
const flocksOn = (date, only = null) => S.scoped('flocks')
  .filter((f) => f.placedDate <= date && (f.status !== 'closed' || (f.closedDate || '9999') >= date) && (!only || f.id === only))
  .sort((a, b) => a.placedDate.localeCompare(b.placedDate));

const logOf = (flockId, date) => S.get('logs', `${flockId}_${date}`);

function dayState(date, list) {
  if (!list.length) return 'off';
  const done = list.filter((f) => logOf(f.id, date)).length;
  if (done === list.length) return 'ok';
  return date < today() ? 'miss' : 'todo';
}

// ---------- calendar picker ----------
function openCalendar(date, only, onPick) {
  let month = monthKey(date);
  const m = UI.modal({ title: 'Pick a day', size: 'sm', fullscreenMobile: false, body: '<div class="cal-host"></div>' });
  const draw = () => {
    const [y, mo] = month.split('-').map(Number); const first = new Date(y, mo - 1, 1).getDay(); const n = daysInMonth(month);
    const label = new Date(y, mo - 1, 1).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });
    let cells = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<div class="dow">${d}</div>`).join('') + '<div></div>'.repeat(first);
    for (let d = 1; d <= n; d++) {
      const iso = `${month}-${String(d).padStart(2, '0')}`; const st = iso > today() ? 'off' : dayState(iso, flocksOn(iso, only));
      cells += `<button type="button" class="day ${st === 'ok' ? 'ok' : st === 'miss' ? 'miss' : ''} ${iso === today() ? 'today' : ''} ${iso === date ? 'sel' : ''} ${st === 'off' ? 'off' : ''}" data-d="${iso}" ${iso > today() ? 'disabled' : ''}>${d}</button>`;
    }
    m.$el.find('.cal-host').html(`<div class="d-flex align-items-center justify-content-between mb-3"><button class="btn btn-light btn-icon cm-prev" aria-label="Previous month"><i class="bi bi-chevron-left"></i></button>
      <b>${esc(label)}</b><button class="btn btn-light btn-icon cm-next" aria-label="Next month"><i class="bi bi-chevron-right"></i></button></div><div class="cal">${cells}</div>
      <div class="d-flex gap-3 small mt-3 text-muted-2"><span><i class="bi bi-square-fill text-pos"></i> logged</span><span><i class="bi bi-square-fill text-neg"></i> missing</span></div>`);
  };
  draw();
  const shift = (k) => { const [y, mo] = month.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; draw(); };
  m.$el.on('click', '.cm-prev', () => shift(-1)); m.$el.on('click', '.cm-next', () => shift(1));
  m.$el.on('click', '.day:not(.off,[disabled])', function () { const d = this.dataset.d; m.close(); onPick(d); });
  m.$el.on('click', '.day.off:not([disabled])', function () { const d = this.dataset.d; m.close(); onPick(d); });
}

// ---------- one flock's card ----------
function medLine(l = {}) {
  return `<div class="row g-2 med-line mb-2"><div class="col-12 col-sm-5"><input class="form-control ml-name" list="med-names" placeholder="Medicine / vaccine" value="${esc(l.name || '')}"></div>
    <div class="col-5 col-sm-3"><input class="form-control num-in ml-qty" inputmode="decimal" placeholder="Qty" value="${l.qty || ''}"></div>
    <div class="col-5 col-sm-3"><select class="form-select ml-unit">${MED_UNITS.map((u) => `<option ${u === (l.unit || 'pcs') ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
    <div class="col-2 col-sm-1 d-flex align-items-center"><button type="button" class="btn btn-light btn-icon rm-med" aria-label="Remove"><i class="bi bi-x-lg"></i></button></div></div>`;
}

function card(f, date) {
  const s = getSettings(); const log = logOf(f.id, date); const layer = Calc.isLayer(f); const twice = s.logTimes !== 'once';
  const day = daysBetween(f.placedDate, date) + 1; const st = Calc.flockStats(f.id, date);
  const prev = Calc.logsOf(f.id).filter((l) => l.date < date).pop();
  const goal = goalAt(day, f.goalWeight || s.goalWeight, f.cycleDays || s.cycleDays);
  const feedHint = prev ? `yesterday ${fmtDec(Calc.logFeed(prev), 1)}` : '';
  const fuelLabel = s.brooderFuel === 'gas' ? 'Brooder gas (kg)' : 'Brooder diesel (litres)';
  const e = log?.eggs || {};
  const eggTotal = Calc.logEggs(log || {});
  const moreOpen = !!(log && (log.water || log.diesel || log.brooder || log.culls || log.eggWeight));
  return `<div class="log-card ${log ? 'saved' : ''}" data-f="${esc(f.id)}">
    <div class="log-head"><span class="ico ${layer ? 'y' : 'p'}" style="width:44px;height:44px"><i class="bi bi-${layer ? 'egg' : 'egg-fried'}"></i></span>
      <div class="flex-grow-1"><div class="fw-bold">${esc(Calc.flockName(f))}</div><div class="small text-muted-2">Day ${day}${layer ? '' : ` of ${f.cycleDays || s.cycleDays}`} · ${fmtNum(st.alive)} birds</div></div>
      ${log ? '<span class="pill pill-ok saved-pill"><i class="bi bi-check2"></i>Saved</span>' : ''}</div>
    <div class="log-grid">
      ${UI.stepper('deathsAM', log?.deathsAM, { label: twice ? 'Deaths · morning' : 'Deaths today', unit: 'birds', big: true })}
      ${twice ? UI.stepper('deathsPM', log?.deathsPM, { label: 'Deaths · evening', unit: 'birds', big: true }) : ''}
      ${UI.stepper('feedDay', log?.feedDay, { label: twice ? 'Feed · morning' : 'Feed today', unit: `bags${feedHint ? ' · ' + feedHint : ''}`, step: 0.5, big: true })}
      ${twice ? UI.stepper('feedNight', log?.feedNight, { label: 'Feed · evening', unit: 'bags', step: 0.5, big: true }) : ''}
      ${layer ? `<div class="wide"><div class="form-label fw-bold mb-1">Eggs collected <span class="egg-total small text-muted-2">${eggTotal ? `${fmtNum(eggTotal)} total` : ''}</span></div>
        <div class="row g-2">${EGG_FIELDS.map((x) => `<div class="col-4"><label class="small text-muted-2 fw-bold">${esc(x.label)}</label><input name="egg_${x.id}" class="form-control num-in" inputmode="numeric" placeholder="0" value="${e[x.id] || ''}"></div>`).join('')}</div></div>`
    : `<div class="wide"><label class="form-label fw-bold mb-1">Average weight (grams)</label><input name="weight" class="form-control num-in fs-5" inputmode="decimal" placeholder="Optional · goal about ${fmtNum(goal)} g today" value="${log?.weight || ''}">
        ${st.lastWeight && !log?.weight ? `<div class="form-text">Last weight: ${fmtNum(st.lastWeight)} g</div>` : ''}</div>`}
    </div>
    <details class="mt-3" ${moreOpen ? 'open' : ''}><summary class="fw-bold text-primary" style="cursor:pointer">More: culls, water, fuel${layer ? ', egg weight' : ''}</summary>
      <div class="row g-2 mt-1">
        <div class="col-6"><label class="small fw-bold text-muted-2">Culled birds</label><input name="culls" class="form-control num-in" inputmode="numeric" placeholder="0" value="${log?.culls || ''}"></div>
        <div class="col-6"><label class="small fw-bold text-muted-2">Water used (litres)</label><input name="water" class="form-control num-in" inputmode="decimal" placeholder="0" value="${log?.water || ''}"></div>
        ${s.brooderFuel !== 'none' && !layer && day <= 28 ? `<div class="col-6"><label class="small fw-bold text-muted-2">${fuelLabel}</label><input name="brooder" class="form-control num-in" inputmode="decimal" placeholder="0" value="${log?.brooder || ''}"></div>` : ''}
        <div class="col-6"><label class="small fw-bold text-muted-2">Generator diesel (litres)</label><input name="diesel" class="form-control num-in" inputmode="decimal" placeholder="0" value="${log?.diesel || ''}"></div>
        ${layer ? `<div class="col-6"><label class="small fw-bold text-muted-2">Egg weight (grams)</label><input name="eggWeight" class="form-control num-in" inputmode="decimal" placeholder="0" value="${log?.eggWeight || ''}"></div>` : ''}
      </div></details>
    <details class="mt-2" ${log?.meds?.length ? 'open' : ''}><summary class="fw-bold text-primary" style="cursor:pointer">Medicine / vaccine given</summary>
      <div class="mt-2 med-lines">${(log?.meds?.length ? log.meds : []).map(medLine).join('')}</div><button type="button" class="btn btn-light btn-sm add-med"><i class="bi bi-plus-lg"></i>Add medicine</button></details>
    <input name="note" class="form-control mt-3" maxlength="200" placeholder="Note for today (optional)" value="${esc(log?.note || '')}">
    <button type="button" class="btn ${log ? 'btn-light' : 'btn-primary'} w-100 mt-3 save-one"><i class="bi bi-check2-circle"></i>${log ? 'Update this log' : 'Save log'}</button></div>`;
}

function readCard($c, f, date) {
  const num = (n) => UI.val($c.find(`[name=${n}]`).val());
  const layer = Calc.isLayer(f);
  const rec = { id: `${f.id}_${date}`, flockId: f.id, date, deathsAM: Math.round(num('deathsAM')), deathsPM: Math.round(num('deathsPM')), culls: Math.round(num('culls')),
    feedDay: num('feedDay'), feedNight: num('feedNight'), water: num('water'), diesel: num('diesel'), brooder: num('brooder'), note: clean($c.find('[name=note]').val(), 200) };
  if (layer) {
    rec.eggs = Object.fromEntries(EGG_FIELDS.map((x) => [x.id, Math.round(num(`egg_${x.id}`))]));
    rec.eggWeight = num('eggWeight');
  } else {
    rec.weight = num('weight');
    if (rec.weight && (rec.weight < 30 || rec.weight > 4500)) throw new Error(`${Calc.flockName(f)}: the weight should be in grams, for example 1850.`);
  }
  rec.meds = $c.find('.med-line').map(function () { const $l = $(this); return { name: clean($l.find('.ml-name').val(), 60), qty: UI.val($l.find('.ml-qty').val()), unit: $l.find('.ml-unit').val() }; }).get().filter((m) => m.name && m.qty > 0);
  return rec;
}

// ---------- the page ----------
export default {
  live: false,
  async render(el, { params, query }) {
    const $el = $(el); const only = params[0] || null;
    let date = /^\d{4}-\d{2}-\d{2}$/.test(query.date || '') ? query.date : today();
    if (date > today()) date = today();
    const touched = new Set();
    const canEdit = Auth.can('daily.edit');

    const draw = () => {
      const list = flocksOn(date, only);
      const meds = [...new Set([...Calc.stockLevels().meds.map((m) => m.name), ...S.all('vaccines').map((v) => v.name)])].filter(Boolean);
      const pendingToday = S.all('vaccines').filter((v) => v.dueDate === date && v.status !== 'done' && list.some((f) => f.id === v.flockId));
      const isToday = date === today();
      $el.html(`${UI.pageHeader('Daily log', '<button class="btn btn-light btn-icon btn-cal" aria-label="Calendar"><i class="bi bi-calendar3"></i></button>', only ? `#/flocks/${only}` : null, only ? Calc.flockName(S.get('flocks', only)) : '')}
        <div class="date-strip"><button class="btn btn-light btn-icon ds-prev" aria-label="Previous day"><i class="bi bi-chevron-left"></i></button>
          <div class="ds-mid">${isToday ? 'Today' : esc(fmtWeekday(date))}<small>${esc(fmtDate(date))}</small><input type="date" class="ds-input" value="${date}" max="${today()}" aria-label="Choose date"></div>
          <button class="btn btn-light btn-icon ds-next" aria-label="Next day" ${isToday ? 'disabled' : ''}><i class="bi bi-chevron-right"></i></button></div>
        <datalist id="med-names">${meds.map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
        ${pendingToday.length ? `<a class="attn warn" href="#/health"><i class="lead bi bi-shield-plus"></i><span>${pendingToday.length === 1 ? `${esc(pendingToday[0].name)} is due` : `${pendingToday.length} vaccines are due`} on this day</span><i class="go bi bi-chevron-right"></i></a>` : ''}
        ${list.length ? list.map((f) => card(f, date)).join('') : UI.emptyState(only ? 'This flock was not running on this day.' : 'No running flock on this day. Start one when birds arrive.', 'journal', only ? '' : '<a class="btn btn-primary" href="#/flocks">Go to flocks</a>')}
        ${list.length > 1 && canEdit ? '<div class="sticky-save"><button class="btn btn-primary btn-lg w-100 save-all"><i class="bi bi-check2-all"></i>Save all changed</button></div>' : ''}`);
      if (!canEdit) $el.find('input,button.save-one,button.add-med,select,summary').prop('disabled', true);
      touched.clear();
    };
    draw();

    const go = (d) => { date = d > today() ? today() : d; history.replaceState(null, '', `#/daily${only ? '/' + only : ''}?date=${date}`); draw(); window.scrollTo(0, 0); };
    $el.on('click', '.ds-prev', () => go(addDays(date, -1)));
    $el.on('click', '.ds-next', () => go(addDays(date, 1)));
    $el.on('change', '.ds-input', function () { if (this.value) go(this.value); });
    $el.on('click', '.btn-cal', () => openCalendar(date, only, go));
    $el.on('input change', '.log-card input, .log-card select', function () { touched.add($(this).closest('.log-card').data('f')); });
    $el.on('click', '.st-minus, .st-plus', function () { touched.add($(this).closest('.log-card').data('f')); });
    $el.on('input', '[name^=egg_]', function () {
      const $c = $(this).closest('.log-card'); const t = EGG_FIELDS.reduce((a, x) => a + UI.val($c.find(`[name=egg_${x.id}]`).val()), 0);
      $c.find('.egg-total').text(t ? `${fmtNum(t)} total` : '');
    });
    $el.on('click', '.add-med', function () { $(this).prev('.med-lines').append(medLine()); touched.add($(this).closest('.log-card').data('f')); });
    $el.on('click', '.rm-med', function () { touched.add($(this).closest('.log-card').data('f')); $(this).closest('.med-line').remove(); });

    const saveCards = async (ids) => {
      const recs = [];
      for (const id of ids) {
        const f = S.get('flocks', id); const $c = $el.find(`.log-card[data-f="${id}"]`);
        const prevLog = logOf(id, date);
        recs.push({ f, rec: { ...(prevLog || {}), ...readCard($c, f, date) }, $c });
      }
      await S.batch(recs.map(({ rec }) => ({ store: 'logs', put: S.stamp('logs', rec) })));
      let warned = false;
      for (const { f, rec, $c } of recs) {
        $c.addClass('saved').find('.save-one').removeClass('btn-primary').addClass('btn-light').html('<i class="bi bi-check2-circle"></i>Update this log');
        if (!$c.find('.saved-pill').length) $c.find('.log-head').append('<span class="pill pill-ok saved-pill"><i class="bi bi-check2"></i>Saved</span>');
        touched.delete(f.id);
        const st = Calc.flockStats(f.id, date); const dead = Calc.logDeaths(rec); const pct = st.alive + dead > 0 ? (dead / (st.alive + dead)) * 100 : 0;
        if (pct >= MORTALITY.dailyWarn) { warned = true; UI.toast(`${Calc.flockName(f)}: ${dead} deaths today (${fmtDec(pct, 1)}%). Check the birds.`, 'warning', 6000); }
      }
      if (!warned) UI.toast(recs.length > 1 ? `${recs.length} logs saved` : 'Log saved');
    };
    $el.on('click', '.save-one', async function () {
      try { await saveCards([$(this).closest('.log-card').data('f')]); } catch (e) { UI.toastError(e); }
    });
    $el.on('click', '.save-all', async () => {
      const ids = [...touched];
      if (!ids.length) { UI.toast('Nothing changed. Tap "Save log" on a flock to record a day with no changes.', 'info'); return; }
      try { await saveCards(ids); } catch (e) { UI.toastError(e); }
    });
  },
};
