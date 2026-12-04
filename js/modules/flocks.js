// Flocks: the list, one flock's pages (overview, money, log, health, report), birds arrival and closing.
import * as UI from '../core/ui.js';
import { esc, today, addDays, daysBetween, clean, fmtDate, fmtDay, fmtNum, fmtDec, fmtPct, round0, round1, sum, dateLocale } from '../core/utils.js';
import { money, signed, moneyCls, txnRow, dayLabel } from '../core/views.js';
import { getSettings } from '../core/settings.js';
import { VACCINE_PROGRAMS, MORTALITY } from '../core/consts.js';
import { lineChart, barChart, shareBars, ring } from '../core/charts.js';
import { printHTML, shareWhatsApp } from '../core/share.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';
import { payFields, bindPay, readPay, partyField, bindParties, saveTxn, setTotal, totalBox, openTxn, saleForm, expenseForm, purchasePicker } from './money.js';

const $ = window.jQuery;

const mortCls = (m) => (m >= MORTALITY.flockBad ? 'text-neg' : m >= MORTALITY.flockWarn ? 'text-warn' : '');
const typeLabel = (f) => (f.type === 'layer' ? 'Layer' : 'Broiler');
const money0 = (n) => money(Math.round(n));

// ---------- a flock card (used here and on the home page) ----------
export function flockCard(f, { href = `#/flocks/${f.id}` } = {}) {
  const st = Calc.flockStats(f.id); const layer = Calc.isLayer(f); const closed = f.status === 'closed';
  const pct = layer ? 0 : Math.min(100, (st.day / st.cycleDays) * 100);
  const over = !layer && st.day > st.cycleDays;
  const wDiff = st.lastWeight && st.goalWeight ? st.lastWeight - st.goalWeight : null;
  const stats = layer
    ? [[fmtNum(st.alive), 'Birds'], [fmtPct(st.mortality), 'Died', mortCls(st.mortality)], [st.eggsLast ? fmtNum(st.eggsLast) : '–', 'Eggs'], [st.hdp != null ? fmtPct(st.hdp, 0) : '–', 'HDP']]
    : [[fmtNum(st.alive), 'Birds'], [fmtPct(st.mortality), 'Died', mortCls(st.mortality)], [st.lastWeight ? `${fmtDec(st.lastWeight / 1000, 2)}` : '–', 'Kg avg'], [st.fcr ? fmtDec(st.fcr, 2) : '–', 'FCR']];
  const fin = closed && Auth.seesMoney() ? Calc.flockFinance(f.id) : null;
  return `<a href="${esc(href)}" class="flock-card">
    <div class="fc-top">${layer ? `<span class="ico y" style="width:56px;height:56px;font-size:1.6rem"><i class="bi bi-egg"></i></span>` : ring(pct, closed ? '✓' : `${st.day}`, closed ? 'done' : `of ${st.cycleDays}`, over ? 'var(--c-red)' : 'var(--c-primary)')}
      <div class="flex-grow-1 min-w-0"><div class="fc-name">${esc(Calc.flockName(f))}</div>
        <div class="fc-sub">${esc(typeLabel(f))} · ${fmtNum(st.placed)} birds · ${fmtDate(f.placedDate)}${closed ? ` → ${fmtDate(f.closedDate)}` : ''}</div></div>
      ${closed ? '<span class="pill">Closed</span>' : st.logged ? '<span class="pill pill-ok"><i class="bi bi-check2"></i>Logged</span>' : '<span class="pill pill-warn">Log due</span>'}</div>
    <div class="fc-stats">${stats.map(([v, l, c]) => `<div class="fc-stat"><b class="${c || ''}">${v}</b><small>${l}</small></div>`).join('')}</div>
    <div class="fc-foot"><span class="${wDiff == null ? 'text-muted-2' : wDiff >= 0 ? 'text-pos' : 'text-neg'}">${wDiff == null || layer || closed ? '' : `${wDiff >= 0 ? '▲' : '▼'} ${fmtNum(Math.abs(wDiff))} g ${wDiff >= 0 ? 'above' : 'below'} goal`}</span>
      ${fin ? `<b class="${moneyCls(fin.profit)}">${signed(Math.round(fin.profit))}</b>` : '<i class="bi bi-chevron-right text-muted-2"></i>'}</div></a>`;
}

// ---------- houses ----------
export async function editHouse(house = null) {
  Auth.require('flock.edit');
  return UI.formModal({
    title: house ? 'Edit house' : 'New house', submitLabel: 'Save house',
    body: `<div class="row g-3">${UI.field('House name', UI.input('name', house?.name, { ph: 'e.g. Shed 1', attrs: 'maxlength="40" required' }))}
      ${UI.field('Capacity (birds)', UI.numInput('capacity', house?.capacity), { hint: 'Optional. Used to show how full the house is.' })}</div>`,
    onSubmit: async (v) => {
      const name = clean(v.name, 40); if (!name) throw new Error('Enter the house name.');
      if (S.scoped('houses').some((h) => h.id !== house?.id && h.name.toLowerCase() === name.toLowerCase())) throw new Error('A house with this name already exists.');
      return S.save('houses', { ...(house || {}), name, capacity: Math.round(UI.val(v.capacity)) });
    },
  });
}

// ---------- birds arrival ----------
export async function startFlock({ type = 'broiler' } = {}) {
  Auth.require('flock.edit');
  const st = getSettings();
  const houses = S.scoped('houses');
  if (!houses.length) { await editHouse(); if (!S.scoped('houses').length) return null; }
  const occupied = new Set(Calc.activeFlocks().map((f) => f.houseId));
  const hs = S.scoped('houses');
  const free = hs.find((h) => !occupied.has(h.id)) || hs[0];
  return UI.formModal({
    title: 'Birds arrival', submitLabel: 'Start flock', size: 'lg',
    body: `<div class="row g-3">
      ${UI.field('Type of birds', UI.seg('type', [{ value: 'broiler', label: 'Broiler (meat)', icon: 'egg-fried' }, { value: 'layer', label: 'Layer (eggs)', icon: 'egg' }], type))}
      ${UI.field('House', `<select name="houseId" class="form-select">${hs.map((h) => `<option value="${esc(h.id)}" ${h.id === free?.id ? 'selected' : ''}>${esc(h.name)}${occupied.has(h.id) ? ' (has a flock)' : ''}</option>`).join('')}</select>`, { cls: 'col-8' })}
      <div class="col-4 d-flex align-items-end"><button type="button" class="btn btn-light w-100 add-house"><i class="bi bi-plus-lg"></i>House</button></div>
      ${UI.field('Arrival date (day 1)', UI.input('date', today(), { type: 'date' }))}
      ${partyField('Hatchery / chick supplier', null, 'supplier', { noneLabel: 'Not recorded' })}
      ${UI.field('Chicks bought', UI.numInput('birds', '', { cls: 'fs-4' }), { cls: 'col-6' })}
      ${UI.field('Free chicks', UI.numInput('free', ''), { cls: 'col-6', hint: `Usually about ${st.freeChickPct}% extra. Filled in for you.` })}
      ${UI.field('Rate per chick', UI.numInput('rate', ''), { cls: 'col-6' })}
      ${UI.field('Flock name (optional)', UI.input('name', '', { ph: 'e.g. Shed 1 – March' }), { cls: 'col-6' })}
      <div class="col-12 broiler-only"><div class="row g-3">${UI.field('Target weight (grams)', UI.numInput('goal', st.goalWeight), { cls: 'col-6' })}${UI.field('Planned days', UI.numInput('cycle', st.cycleDays), { cls: 'col-6' })}</div></div>
      ${totalBox('Chick cost')}
      ${payFields({ mode: 'full', label: 'Paid from' })}
      <div class="col-12"><label class="form-check d-flex gap-2 align-items-center"><input type="checkbox" class="form-check-input mt-0" name="vacc" value="1" checked><span>Add the vaccine schedule <small class="text-muted-2">(you can change it later; confirm dates with your vet)</small></span></label></div></div>`,
    onShown($el) {
      bindParties($el); bindPay($el);
      const calc = () => {
        const layer = $el.find('[name=type]:checked').val() === 'layer';
        $el.find('.broiler-only').toggleClass('d-none', layer);
        setTotal($el, Math.round(UI.val($el.find('[name=birds]').val()) * UI.val($el.find('[name=rate]').val())));
      };
      let freeTouched = false;
      $el.on('input', '[name=free]', () => { freeTouched = true; });
      $el.on('input', '[name=birds]', function () { if (!freeTouched) $el.find('[name=free]').val(Math.round((UI.val(this.value) * st.freeChickPct) / 100) || ''); });
      $el.on('input change', 'input, select', calc);
      $el.on('click', '.add-house', async () => {
        const h = await editHouse(); if (!h) return;
        $el.find('[name=houseId]').append(`<option value="${esc(h.id)}" selected>${esc(h.name)}</option>`).val(h.id);
      });
      calc();
    },
    onSubmit: async (v) => {
      const birds = Math.round(UI.val(v.birds)); const freeB = Math.round(UI.val(v.free)); const rate = UI.val(v.rate);
      if (birds <= 0) throw new Error('Enter how many chicks you bought.');
      if (v.date > today()) throw new Error('The arrival date cannot be in the future.');
      const house = S.get('houses', v.houseId); if (!house) throw new Error('Choose a house.');
      const amount = Math.round(birds * rate);
      const layer = v.type === 'layer';
      const monthYear = new Date(`${v.date}T00:00:00`).toLocaleDateString(dateLocale(), { month: 'short', year: 'numeric' });
      const flock = S.stamp('flocks', { name: clean(v.name, 60) || `${house.name} · ${monthYear}`, type: v.type, houseId: house.id, farmId: house.farmId, placedDate: v.date, birdsBought: birds, freeBirds: freeB,
        goalWeight: layer ? 0 : Math.round(UI.val(v.goal)) || st.goalWeight, cycleDays: layer ? 0 : Math.round(UI.val(v.cycle)) || st.cycleDays, status: 'active', hatchery: v.partyId || null });
      const ops = [{ store: 'flocks', put: flock }];
      if (amount > 0) {
        const { paid, accountId } = readPay(v, amount, v.partyId);
        ops.push({ store: 'txns', put: S.stamp('txns', { kind: 'purchase', purchaseType: 'chicks', category: 'Chicks', date: v.date, flockId: flock.id, farmId: house.farmId, partyId: v.partyId || null,
          qty: birds, unit: 'chicks', rate, amount, paid, accountId, details: { freeBirds: freeB }, note: '' }) });
      }
      if (v.vacc) {
        for (const p of VACCINE_PROGRAMS[layer ? 'layer' : 'broiler']) {
          ops.push({ store: 'vaccines', put: S.stamp('vaccines', { flockId: flock.id, name: p.name, route: p.route, day: p.day, dueDate: addDays(v.date, p.day - 1), status: 'pending' }) });
        }
      }
      await S.batch(ops);
      UI.toast('Flock started. Fill in its daily log each day.');
      location.hash = `#/flocks/${flock.id}`;
      return flock;
    },
  });
}

// ---------- edit / close / reopen / delete ----------
export async function editFlock(f) {
  Auth.require('flock.edit');
  const chick = Calc.txnsOf(f.id).find((t) => t.kind === 'purchase' && t.purchaseType === 'chicks');
  const hs = S.scoped('houses'); const layer = Calc.isLayer(f);
  return UI.formModal({
    title: 'Edit flock', submitLabel: 'Save changes',
    body: `<div class="row g-3">${UI.field('Name', UI.input('name', f.name, { ph: Calc.flockName({ ...f, name: '' }) }))}
      ${UI.field('House', `<select name="houseId" class="form-select">${UI.options(hs, f.houseId)}</select>`)}
      ${UI.field('Arrival date (day 1)', UI.input('date', f.placedDate, { type: 'date' }))}
      ${UI.field('Chicks bought', UI.numInput('birds', f.birdsBought), { cls: 'col-6' })}${UI.field('Free chicks', UI.numInput('free', f.freeBirds), { cls: 'col-6' })}
      ${chick ? UI.field('Rate per chick', UI.numInput('rate', chick.rate), { hint: 'Changing this also changes the chick bill.' }) : ''}
      ${layer ? '' : `${UI.field('Target weight (grams)', UI.numInput('goal', f.goalWeight), { cls: 'col-6' })}${UI.field('Planned days', UI.numInput('cycle', f.cycleDays), { cls: 'col-6' })}`}</div>`,
    onSubmit: async (v) => {
      const birds = Math.round(UI.val(v.birds)); if (birds <= 0) throw new Error('Enter the number of chicks.');
      const house = S.get('houses', v.houseId);
      const ops = [{ store: 'flocks', put: S.stamp('flocks', { ...f, name: clean(v.name, 60), houseId: house.id, farmId: house.farmId, placedDate: v.date, birdsBought: birds, freeBirds: Math.round(UI.val(v.free)),
        ...(layer ? {} : { goalWeight: Math.round(UI.val(v.goal)) || f.goalWeight, cycleDays: Math.round(UI.val(v.cycle)) || f.cycleDays }) }) }];
      if (chick) {
        const rate = UI.val(v.rate); const amount = Math.round(birds * rate);
        ops.push({ store: 'txns', put: S.stamp('txns', { ...chick, date: v.date, qty: birds, rate, amount, paid: Math.min(chick.paid || 0, amount) }) });
      }
      if (v.date !== f.placedDate) for (const vac of S.all('vaccines').filter((x) => x.flockId === f.id && x.day)) ops.push({ store: 'vaccines', put: S.stamp('vaccines', { ...vac, dueDate: addDays(v.date, vac.day - 1) }) });
      await S.batch(ops); return true;
    },
  });
}

export async function closeFlock(f) {
  Auth.require('flock.edit');
  const st = Calc.flockStats(f.id); const stock = Calc.stockLevels(); const rate = Calc.lastFeedRatePerBag();
  const suggest = Math.round(Math.max(0, stock.feed.left) * rate);
  return UI.formModal({
    title: `Close ${Calc.flockName(f)}`, submitLabel: 'Close flock',
    body: `<div class="row g-3">
      <div class="col-12"><div class="alert alert-info small mb-0">Closing finishes this flock's report. ${st.alive > 0 ? `<b>${fmtNum(st.alive)} birds</b> are still counted as alive. Record a sale for them first, or they will be counted as lost.` : 'All birds are accounted for.'}</div></div>
      ${UI.field('Closing date', UI.input('date', today(), { type: 'date' }))}
      ${UI.field('Value of stock left over', UI.numInput('deduction', ''), { hint: stock.feed.left > 0 ? `Feed, medicine or fuel that stays for the next flock is not a cost of this one. About ${fmtDec(stock.feed.left, 1)} bags of feed are left. ${suggest ? `<button type="button" class="pill pill-main border-0 use-sug" data-v="${suggest}">Use Rs ${fmtNum(suggest)}</button>` : ''}` : 'Leave empty if nothing is left over.' })}
      ${UI.field('Note', UI.input('note', '', { ph: 'Anything to remember about this flock' }))}</div>`,
    onShown($el) { $el.on('click', '.use-sug', function () { $el.find('[name=deduction]').val(this.dataset.v); }); },
    onSubmit: async (v) => {
      if (v.date < f.placedDate) throw new Error('The closing date is before the arrival date.');
      await S.save('flocks', { ...f, status: 'closed', closedDate: v.date, closing: { deduction: Math.round(UI.val(v.deduction)), remaining: st.alive, note: clean(v.note, 200) } });
      UI.toast('Flock closed'); return true;
    },
  });
}

async function reopenFlock(f) {
  if (!await UI.confirmDialog('Open this flock again? Its figures will go back to running totals.', { okLabel: 'Open again' })) return;
  await S.save('flocks', { ...f, status: 'active', closedDate: null, closing: null });
}

// ---------- the list ----------
const listMem = { tab: 'running' };
async function renderList(el, query) {
  const $el = $(el); if (query.tab) listMem.tab = query.tab === 'closed' ? 'closed' : 'running';
  let tab = listMem.tab;
  const canEdit = Auth.can('flock.edit');
  const draw = () => {
    const all = S.scoped('flocks'); const run = all.filter((f) => f.status !== 'closed').sort((a, b) => a.placedDate.localeCompare(b.placedDate));
    const closed = all.filter((f) => f.status === 'closed').sort((a, b) => (b.closedDate || '').localeCompare(a.closedDate || ''));
    const list = tab === 'closed' ? closed : run;
    const empty = tab === 'closed' ? UI.emptyState('No closed flocks yet. When a batch is finished, close it to see its final report.', 'archive')
      : UI.emptyState('No running flock. Tap "New flock" when birds arrive.', 'egg', canEdit ? '<button class="btn btn-primary btn-start"><i class="bi bi-plus-lg"></i>New flock</button>' : '');
    $el.html(`${UI.pageHeader('Flocks', canEdit ? '<button class="btn btn-primary btn-start"><i class="bi bi-plus-lg"></i>New flock</button>' : '')}
      <div class="seg-tabs"><button data-tab="running" class="${tab === 'running' ? 'active' : ''}">Running (${run.length})</button><button data-tab="closed" class="${tab === 'closed' ? 'active' : ''}">Closed (${closed.length})</button></div>
      ${list.length ? list.map((f) => flockCard(f)).join('') : empty}
      ${tab === 'closed' && closed.length > 1 && Auth.seesMoney() ? compareTable(closed) : ''}`);
  };
  draw();
  $el.on('click', '[data-tab]', function () { tab = listMem.tab = this.dataset.tab; draw(); });
  $el.on('click', '.btn-start', () => startFlock());
  $el.on('click', '[data-cmp]', function () { location.hash = `#/flocks/${this.dataset.cmp}`; });
}

function compareTable(closed) {
  const rows = Calc.flockRows(closed);
  const best = (key, low) => { const v = rows.map((r) => r.fin[key] ?? r.st[key]).filter((x) => x != null && x > 0); return v.length ? (low ? Math.min(...v) : Math.max(...v)) : null; };
  const bestFcr = best('fcr', true); const bestEpef = best('epef');
  return `<h2 class="sec-title"><i class="bi bi-bar-chart"></i>Compare closed flocks</h2><div class="p-card" style="padding:6px"><div class="table-responsive"><table class="table table-sm table-report align-middle mb-0">
    <thead><tr><th>Flock</th><th class="num">Birds</th><th class="num">Died %</th><th class="num">FCR</th><th class="num">Avg kg</th><th class="num">EPEF</th><th class="num">Profit</th><th class="num">Per kg</th></tr></thead><tbody>
    ${rows.map(({ f, fin, st }) => `<tr data-cmp="${esc(f.id)}" style="cursor:pointer"><td class="text-nowrap">${esc(Calc.flockName(f))}<div class="small text-muted-2">${fmtDate(f.placedDate)}</div></td><td class="num">${fmtNum(st.placed)}</td>
      <td class="num ${mortCls(st.mortality)}">${fmtDec(st.mortality, 1)}</td><td class="num ${st.fcr && st.fcr === bestFcr ? 'text-pos fw-bold' : ''}">${st.fcr ? fmtDec(st.fcr, 2) : '–'}</td>
      <td class="num">${st.avgKg ? fmtDec(st.avgKg, 2) : '–'}</td><td class="num ${st.epef && st.epef === bestEpef ? 'text-pos fw-bold' : ''}">${st.epef ? fmtNum(st.epef) : '–'}</td>
      <td class="num ${moneyCls(fin.profit)}">${fmtNum(fin.profit)}</td><td class="num ${moneyCls(fin.profitPerKg)}">${st.soldKg ? fmtDec(fin.profitPerKg, 1) : '–'}</td></tr>`).join('')}</tbody></table></div></div>`;
}

// ---------- one flock ----------
const TABS = [['overview', 'Overview'], ['money', 'Money'], ['log', 'Daily log'], ['health', 'Health'], ['report', 'Report']];

async function renderDetail(el, id, setTitle, query) {
  const $el = $(el); const f0 = S.get('flocks', id);
  if (!f0) { $el.html(UI.emptyState('This flock was not found.', 'question-circle', '<a class="btn btn-primary" href="#/flocks">Back to flocks</a>')); return; }
  let tab = TABS.some(([k]) => k === query.tab) ? query.tab : 'overview';
  const showMoney = Auth.seesMoney();
  const tabs = TABS.filter(([k]) => showMoney || !['money'].includes(k));
  if (!tabs.some(([k]) => k === tab)) tab = 'overview';
  setTitle(Calc.flockName(f0));

  const draw = () => {
    const f = S.get('flocks', id); if (!f) { location.hash = '#/flocks'; return; }
    const closed = f.status === 'closed'; const st = Calc.flockStats(id);
    const head = `${UI.pageHeader(Calc.flockName(f), `${Auth.can('flock.edit') ? '<button class="btn btn-light btn-icon btn-menu" aria-label="More"><i class="bi bi-three-dots-vertical"></i></button>' : ''}`, '#/flocks',
      `${typeLabel(f)} · ${fmtNum(st.placed)} birds · from ${fmtDate(f.placedDate)}${closed ? ` to ${fmtDate(f.closedDate)}` : ` · ${dayLabel(st)}`}`)}
      <div class="seg-tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>`;
    const body = { overview: overview, money: moneyTab, log: logTab, health: healthTab, report: reportTab }[tab](f, st, closed);
    $el.html(head + `<div class="tab-body">${body}</div>`);
  };
  draw();

  $el.on('click', '[data-tab]', function () { tab = this.dataset.tab; history.replaceState(null, '', `#/flocks/${id}?tab=${tab}`); draw(); window.scrollTo(0, 0); });
  $el.on('click', '[data-txn]', function () { openTxn(this.dataset.txn); });
  $el.on('click', '[data-href]', function () { location.hash = this.dataset.href; });
  $el.on('click', '.act-log', () => { location.hash = `#/daily/${id}`; });
  $el.on('click', '.act-sell', () => saleForm({ flockId: id }));
  $el.on('click', '.act-expense', () => expenseForm({ flockId: id }));
  $el.on('click', '.act-buy', () => purchasePicker());
  $el.on('click', '.act-close', () => closeFlock(S.get('flocks', id)));
  $el.on('click', '.btn-menu', () => {
    const f = S.get('flocks', id); const isClosed = f.status === 'closed';
    UI.actionSheet(Calc.flockName(f), [
      { icon: 'pencil', label: 'Edit flock', onClick: () => editFlock(f) },
      isClosed ? { icon: 'arrow-counterclockwise', label: 'Open again', onClick: () => reopenFlock(f) } : { icon: 'flag', label: 'Close flock', onClick: () => closeFlock(f) },
      Auth.can('flock.delete') ? { icon: 'trash', label: 'Delete flock', danger: true, onClick: async () => {
        if (!await UI.confirmDialog('Delete this flock with all its daily logs and vaccine records? Money entries stay but lose their flock. This cannot be undone.', { okLabel: 'Delete', okClass: 'btn-danger' })) return;
        await S.removeFlock(id); UI.toast('Flock deleted'); location.hash = '#/flocks';
      } } : null,
    ]);
  });
  $el.on('click', '.share-wa', () => { const f = S.get('flocks', id); shareWhatsApp(reportText(f)); });
  $el.on('click', '.print-report', () => printHTML(reportHTML(S.get('flocks', id)), { title: `Flock report — ${Calc.flockName(S.get('flocks', id))}` }));
  $el.on('click', '.vac-done', async function () {
    const v = S.get('vaccines', this.dataset.id); if (!v) return;
    await S.save('vaccines', { ...v, status: v.status === 'done' ? 'pending' : 'done', doneDate: v.status === 'done' ? null : today() });
  });
}

// --- overview tab ---
function kpi(label, value, sub = '', cls = '') { return `<div class="tile ${cls}"><div class="stat-l">${label}</div><div class="stat-v">${value}</div>${sub ? `<div class="stat-s">${sub}</div>` : ''}</div>`; }

function overview(f, st, closed) {
  const layer = Calc.isLayer(f); const series = Calc.flockSeries(f.id); const canEdit = Auth.can('flock.edit');
  const sold = Auth.can('sale.add');
  const actions = closed ? '' : `<div class="qa-grid">
      ${Auth.can('daily.edit') ? `<button class="qa act-log"><span class="ico y"><i class="bi bi-journal-plus"></i></span>${st.logged ? 'Edit today' : 'Daily log'}</button>` : ''}
      ${sold ? '<button class="qa act-sell"><span class="ico g"><i class="bi bi-cash-coin"></i></span>Sell</button>' : ''}
      ${Auth.can('purchase.add') ? '<button class="qa act-buy"><span class="ico b"><i class="bi bi-cart-plus"></i></span>Buy</button>' : ''}
      ${Auth.can('expense.add') ? '<button class="qa act-expense"><span class="ico r"><i class="bi bi-receipt"></i></span>Expense</button>' : ''}</div>`;
  const wDiff = st.lastWeight && st.goalWeight ? st.lastWeight - st.goalWeight : null;
  const tiles = layer
    ? [kpi('Birds alive', fmtNum(st.alive), `of ${fmtNum(st.placed)} placed`), kpi('Died', fmtPct(st.mortality), `${fmtNum(st.deaths)} birds`, st.mortality >= MORTALITY.flockWarn ? 'bad' : ''),
      kpi('Eggs (last log)', st.eggsLast ? fmtNum(st.eggsLast) : '–', st.hdp != null ? `${fmtPct(st.hdp, 0)} of birds laying` : ''), kpi('Feed used', `${fmtDec(st.feedBags, 1)} bags`, `${fmtNum(st.feedKg)} kg`)]
    : [kpi('Birds alive', fmtNum(st.alive), `of ${fmtNum(st.placed)} placed`), kpi('Died', fmtPct(st.mortality), `${fmtNum(st.deaths)} birds`, st.mortality >= MORTALITY.flockWarn ? 'bad' : ''),
      kpi('Average weight', st.lastWeight ? `${fmtNum(st.lastWeight)} g` : '–', wDiff == null ? 'Add weight in daily log' : `${wDiff >= 0 ? '+' : '−'}${fmtNum(Math.abs(wDiff))} g vs goal`, wDiff != null && wDiff < -100 ? 'warn' : ''),
      kpi('FCR', st.fcr ? fmtDec(st.fcr, 2) : '–', st.fcr ? `${fmtDec(st.feedBags, 1)} bags used` : 'Needs feed and weight'), ...(st.epef ? [kpi('EPEF', fmtNum(st.epef), 'Higher is better')] : [])];
  const itd = closed || layer ? null : Calc.ifSoldToday(f.id);
  const canMoney = Auth.seesMoney();
  const wChart = !layer && series.some((s) => s.weight) ? `<div class="p-card"><h2><i class="bi bi-graph-up"></i>Weight vs goal (grams)</h2>${lineChart({ labels: series.map((s) => `${s.day}`), series: [{ name: 'Weight', color: 'var(--c-primary)', data: series.map((s) => s.weight) }, { name: 'Goal', color: 'var(--c-green)', dashed: true, data: series.map((s) => s.goal) }] })}</div>` : '';
  const dChart = series.some((s) => s.deaths) ? `<div class="p-card"><h2><i class="bi bi-heartbreak"></i>Deaths each day</h2>${barChart({ labels: series.map((s) => `${s.day}`), data: series.map((s) => s.deaths), color: 'var(--c-red)' })}</div>` : '';
  const fChart = series.some((s) => s.feed) ? `<div class="p-card"><h2><i class="bi bi-basket2"></i>Feed each day (bags)</h2>${barChart({ labels: series.map((s) => `${s.day}`), data: series.map((s) => s.feed), color: 'var(--c-yolk)' })}</div>` : '';
  const eChart = layer && series.some((s) => s.eggs) ? `<div class="p-card"><h2><i class="bi bi-egg"></i>Eggs each day</h2>${barChart({ labels: series.map((s) => `${s.day}`), data: series.map((s) => s.eggs), color: 'var(--c-yolk)' })}</div>` : '';
  const missed = closed ? [] : Calc.missedDays(f.id).filter((d) => d < today());
  return `${actions}
    ${missed.length ? `<div class="attn warn" data-href="#/daily/${esc(f.id)}"><i class="lead bi bi-calendar-x"></i><span>${missed.length} day(s) missing in the log</span><i class="go bi bi-chevron-right"></i></div>` : ''}
    <div class="tiles">${tiles.join('')}</div>
    ${itd && canMoney ? `<div class="p-card"><h2><i class="bi bi-lightning-charge"></i>If you sold today</h2><div class="kv"><span>${fmtNum(itd.birds)} birds · ${fmtDec(itd.kg, 0)} kg at Rs ${fmtNum(itd.rate)}/kg</span><b>${signed(Math.round(itd.value))}</b></div>
      <div class="kv"><span>Expected profit for the whole flock</span><b class="${moneyCls(itd.profit)}">${signed(Math.round(itd.profit))}</b></div><div class="small text-muted-2 mt-2">Market rate of ${esc(fmtDay(itd.rateDate))}. This is an estimate, not a bill.</div></div>` : ''}
    ${wChart}${dChart}${fChart}${eChart}
    ${closed && f.closing?.note ? `<div class="p-card"><h2><i class="bi bi-sticky"></i>Closing note</h2><div>${esc(f.closing.note)}</div></div>` : ''}
    ${!closed && canEdit ? '<button class="btn btn-outline-primary w-100 mb-4 act-close"><i class="bi bi-flag"></i>Close this flock</button>' : ''}`;
}

// --- money tab ---
function moneyTab(f) {
  const fin = Calc.flockFinance(f.id); const st = fin.stats; const txns = Calc.txnsOf(f.id).slice().sort((a, b) => b.date.localeCompare(a.date));
  return `<div class="tiles">${kpi('Sales', money0(fin.revenue), st.soldKg ? `${fmtNum(st.soldKg)} kg sold` : '', 'good')}${kpi('Costs', money0(fin.totalCost), 'all bills + shared share', 'bad')}
      ${kpi(f.status === 'closed' ? 'Profit' : 'Profit so far', signed(Math.round(fin.profit)), f.status === 'closed' ? '' : 'Final when birds are sold', fin.profit >= 0 ? 'good' : 'bad')}
      ${kpi('Cost per bird', `${esc(getSettings().currency)} ${fmtDec(fin.costPerBird, 1)}`, st.soldKg ? `Rs ${fmtDec(fin.costPerKg, 1)} per kg` : '')}</div>
    <div class="p-card"><h2><i class="bi bi-pie-chart"></i>Where the money went</h2>${shareBars([...fin.costRows, ...(fin.shared > 0 ? [{ name: 'Shared farm costs (your share)', value: fin.shared }] : [])], { fmt: (v) => fmtNum(v) })}
      ${fin.instock ? `<div class="kv"><span>Stock left over (not a cost)</span><span>− ${money0(fin.instock)}</span></div>` : ''}</div>
    ${fin.revenueRows.length ? `<div class="p-card"><h2><i class="bi bi-cash-stack"></i>Where the sales came from</h2>${shareBars(fin.revenueRows, { fmt: (v) => fmtNum(v), colors: ['var(--c-green)', 'var(--c-teal)', 'var(--c-blue)'] })}</div>` : ''}
    <h2 class="sec-title"><i class="bi bi-list-ul"></i>Entries for this flock</h2><div class="list-card mb-4">${txns.length ? txns.map((t) => txnRow(t)).join('') : UI.emptyState('No money entries for this flock yet', 'inbox')}</div>`;
}

// --- log tab ---
function logTab(f, st, closed) {
  const logs = Calc.logsOf(f.id).slice().sort((a, b) => b.date.localeCompare(a.date)); const layer = Calc.isLayer(f);
  const missed = Calc.missedDays(f.id).filter((d) => d < today()).length;
  return `${!closed && Auth.can('daily.edit') ? '<button class="btn btn-primary w-100 mb-3 act-log"><i class="bi bi-journal-plus"></i>Fill daily log</button>' : ''}
    <div class="tiles t3"><div class="tile"><div class="stat-l">Days logged</div><div class="stat-v">${logs.length}</div></div><div class="tile ${missed ? 'warn' : 'good'}"><div class="stat-l">Missing</div><div class="stat-v">${missed}</div></div>
      <div class="tile"><div class="stat-l">Deaths</div><div class="stat-v">${fmtNum(st.deaths)}</div></div></div>
    <div class="list-card mb-4">${logs.length ? logs.map((l) => {
    const d = Calc.logDeaths(l); const day = daysBetween(f.placedDate, l.date) + 1;
    return `<button type="button" class="list-row" data-href="#/daily/${esc(f.id)}?date=${l.date}"><span class="ico y"><b style="font-size:.85rem">${day}</b></span>
        <div class="main"><div class="title">${fmtDay(l.date)}</div><div class="sub">${d ? `${d} died · ` : ''}${Calc.logFeed(l) ? `${fmtDec(Calc.logFeed(l), 1)} bags` : 'no feed'}${l.weight ? ` · ${fmtNum(l.weight)} g` : ''}${layer && Calc.logEggs(l) ? ` · ${fmtNum(Calc.logEggs(l))} eggs` : ''}</div></div><i class="bi bi-chevron-right text-muted-2"></i></button>`;
  }).join('') : UI.emptyState('No daily log yet', 'journal')}</div>`;
}

// --- health tab ---
function healthTab(f) {
  const vacs = S.all('vaccines').filter((v) => v.flockId === f.id).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const cases = S.all('cases').filter((c) => c.flockId === f.id).sort((a, b) => b.date.localeCompare(a.date));
  const canEdit = Auth.can('health.edit');
  const stateCls = { done: 'pill-ok', late: 'pill-bad', today: 'pill-warn', soon: 'pill-info', later: '' };
  const stateTxt = { done: 'Done', late: 'Late', today: 'Today', soon: 'Soon', later: 'Later' };
  return `<h2 class="sec-title"><i class="bi bi-shield-check"></i>Vaccines<a class="link" href="#/health">All health</a></h2>
    <div class="list-card mb-3">${vacs.length ? vacs.map((v) => { const s = Calc.vaccineState(v); return `<div class="list-row"><span class="ico ${v.status === 'done' ? 'g' : s === 'late' ? 'r' : 'b'}"><i class="bi bi-shield-${v.status === 'done' ? 'check' : 'plus'}"></i></span>
      <div class="main"><div class="title">${esc(v.name)}</div><div class="sub">${fmtDate(v.dueDate)}${v.route ? ` · ${esc(v.route)}` : ''}${v.day ? ` · day ${v.day}` : ''}</div></div>
      <span class="pill ${stateCls[s]}">${stateTxt[s]}</span>${canEdit ? `<button class="btn btn-sm ${v.status === 'done' ? 'btn-light' : 'btn-primary'} vac-done ms-2" data-id="${esc(v.id)}">${v.status === 'done' ? 'Undo' : 'Done'}</button>` : ''}</div>`; }).join('') : UI.emptyState('No vaccines scheduled for this flock', 'shield')}</div>
    <div class="small text-muted-2 mb-3">Vaccine days are common defaults. Confirm your schedule with your poultry doctor.</div>
    ${cases.length ? `<h2 class="sec-title"><i class="bi bi-bandaid"></i>Disease cases</h2><div class="list-card mb-4">${cases.map((c) => `<div class="list-row"><span class="ico r"><i class="bi bi-bandaid"></i></span><div class="main"><div class="title">${esc(c.disease || c.symptoms || 'Case')}</div><div class="sub">${fmtDate(c.date)}${c.treatment ? ` · ${esc(c.treatment)}` : ''}</div></div></div>`).join('')}</div>` : ''}`;
}

// --- report tab ---
function reportLines(f) {
  const st = Calc.flockStats(f.id, f.closedDate || today()); const fin = Auth.seesMoney() ? Calc.flockFinance(f.id) : null; const layer = Calc.isLayer(f);
  const rows = [['Flock', Calc.flockName(f)], ['Type', typeLabel(f)], ['Arrival', fmtDate(f.placedDate)], ['Status', f.status === 'closed' ? `Closed ${fmtDate(f.closedDate)}` : `Running, day ${st.day}`],
    ['Chicks placed', fmtNum(st.placed)], ['Died', `${fmtNum(st.deaths)} (${fmtDec(st.mortality, 1)}%)`], ['Culled', fmtNum(st.culls)], ['Birds sold', fmtNum(st.soldBirds)], ['Birds alive', fmtNum(st.alive)],
    ['Feed used', `${fmtDec(st.feedBags, 1)} bags (${fmtNum(st.feedKg)} kg)`]];
  if (!layer) rows.push(['Weight sold', `${fmtNum(st.soldKg)} kg`], ['Average weight', st.avgKg ? `${fmtDec(st.avgKg, 2)} kg` : '–'], ['FCR', st.fcr ? fmtDec(st.fcr, 2) : '–'], ['EPEF', st.epef ? fmtNum(st.epef) : '–'], ['Livability', `${fmtDec(st.livability, 1)}%`]);
  else rows.push(['Eggs collected', fmtNum(st.eggs)], ['Last day laying', st.hdp != null ? `${fmtDec(st.hdp, 0)}%` : '–']);
  if (fin) rows.push(['Sales', money0(fin.revenue)], ['Total cost', money0(fin.totalCost)], ['Profit', signed(Math.round(fin.profit))], ['Cost per bird', `${getSettings().currency} ${fmtDec(fin.costPerBird, 1)}`], ...(st.soldKg ? [['Cost per kg', `${getSettings().currency} ${fmtDec(fin.costPerKg, 1)}`], ['Profit per kg', `${getSettings().currency} ${fmtDec(fin.profitPerKg, 1)}`]] : []));
  return rows;
}
const stripTags = (s) => String(s).replace(/<[^>]+>/g, '');
function reportText(f) { const s = getSettings(); return [`*${s.business.name}*`, `Flock report: ${Calc.flockName(f)}`, ...reportLines(f).map(([k, v]) => `${k}: ${stripTags(v)}`)].join('\n'); }
function reportHTML(f) {
  const s = getSettings();
  return `<h2>${esc(s.business.name)}</h2><p>Flock report — ${esc(fmtDate(today()))}</p><table><tbody>${reportLines(f).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('')}</tbody></table>`;
}
function reportTab(f) {
  return `<div class="p-card">${reportLines(f).map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${v}</b></div>`).join('')}</div>
    <div class="d-flex gap-2 mb-4"><button class="btn btn-primary flex-grow-1 print-report"><i class="bi bi-file-earmark-pdf"></i>Save as PDF</button><button class="btn btn-light share-wa"><i class="bi bi-whatsapp"></i>Share</button></div>
    <div class="small text-muted-2 mb-4">FCR = feed used ÷ weight of birds (sold${getSettings().fcrMode === 'sold' ? '' : ' plus still in the shed'}). EPEF = (livability % × average kg × 100) ÷ (days × FCR); above 300 is good.</div>`;
}

export default {
  live: true,
  async render(el, { params, query, setTitle }) {
    if (params[0]) await renderDetail(el, params[0], setTitle, query); else await renderList(el, query);
  },
};
