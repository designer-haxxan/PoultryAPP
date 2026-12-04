// Parties: buyers (brokers, traders, shops) and sellers (feed dealers, hatcheries, medical stores) saved once for the whole business.
import * as UI from '../core/ui.js';
import { esc, today, debounce, fmtDate, fmtNum, num, clean, lc, round2 } from '../core/utils.js';
import { money, balancePill, balanceText, txnTitle, ledgerTable, pager } from '../core/views.js';
import { getSettings } from '../core/settings.js';
import { printHTML, shareWhatsApp } from '../core/share.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';

const $ = window.jQuery;
const TYPES = { customer: 'Buyer', supplier: 'Seller', both: 'Buyer & seller' };
const typeIcon = { customer: 'person', supplier: 'truck', both: 'people' };

export async function editParty(party = null, { type = 'customer' } = {}) {
  const p = party || {};
  const ob = p.openingBalance || 0;
  return UI.formModal({
    title: party ? 'Edit party' : 'New party',
    body: `<div class="row g-3">
      ${UI.field('Name *', UI.input('name', p.name, { attrs: 'maxlength="80" required', ph: 'Person or company' }))}
      ${UI.field('Phone', UI.input('phone', p.phone, { type: 'tel', ph: '03xx xxxxxxx' }), { cls: 'col-12' })}
      ${UI.field('This party is a', UI.seg('type', [{ value: 'customer', label: 'Buyer', icon: 'person' }, { value: 'supplier', label: 'Seller', icon: 'truck' }, { value: 'both', label: 'Both' }], p.type || type), { hint: 'Buyers buy your birds and eggs. Sellers sell you feed, chicks and medicine.' })}
      ${UI.field('City / address', UI.input('address', p.address))}
      <div class="col-12"><div class="p-card mb-0" style="background:var(--c-surface-2)"><div class="fw-bold mb-2">Opening balance <span class="small text-muted-2">(money already owed before you started using the app)</span></div>
        <div class="row g-2">
          <div class="col-12">${UI.seg('dir', [{ value: 'get', label: 'They owe me' }, { value: 'pay', label: 'I owe them' }], ob < 0 ? 'pay' : 'get')}</div>
          ${UI.field('Amount', UI.numInput('amount', Math.abs(ob) || ''), { cls: 'col-6' })}
          ${UI.field('As of', UI.input('date', p.openingDate || today(), { type: 'date' }), { cls: 'col-6' })}
        </div></div></div>
      ${UI.field('Note', `<textarea name="note" class="form-control" rows="2">${esc(p.note)}</textarea>`)}
      ${party ? `<div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="active" id="pa-active" ${p.active !== false ? 'checked' : ''}><label class="form-check-label" for="pa-active">Active</label></div></div>` : ''}
    </div>`,
    onSubmit: async (v) => {
      const name = clean(v.name, 80); if (!name) throw new Error('Please enter a name.');
      const dup = S.all('parties').find((x) => lc(x.name) === lc(name) && x.id !== party?.id);
      if (dup) throw new Error('A party with this name already exists.');
      const amt = Math.abs(UI.val(v.amount));
      return S.save('parties', { ...p, id: party?.id, name, phone: clean(v.phone, 30), address: clean(v.address), type: v.type, note: clean(v.note, 400),
        openingBalance: v.dir === 'pay' ? -amt : amt, openingDate: v.date || today(), active: party ? !!v.active : true });
    },
  });
}

// Picker: resolves to a party, null (none) or undefined (cancelled). role: 'customer' | 'supplier' | null
export async function partyPicker({ role = null, noneLabel = null, title } = {}) {
  const r = await UI.pick({
    title: title || (role === 'supplier' ? 'Choose seller' : role === 'customer' ? 'Choose buyer' : 'Choose party'),
    noneLabel, placeholder: 'Search name or phone…',
    addNew: Auth.can('party.edit') ? { label: role === 'supplier' ? 'New seller' : 'New buyer', create: () => editParty(null, { type: role || 'customer' }) } : null,
    search: async (q) => {
      const ql = lc(q);
      return S.all('parties').filter((p) => p.active !== false && (!role || p.type === 'both' || p.type === role) && (!ql || lc(`${p.name} ${p.phone}`).includes(ql)))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((p) => { const b = Calc.partyBalance(p.id); return { title: p.name, subtitle: p.phone || TYPES[p.type], right: b > 0.5 ? `Get ${fmtNum(b)}` : b < -0.5 ? `Pay ${fmtNum(-b)}` : '', value: p }; });
    },
  });
  if (r === undefined || r === null) return r;
  return r.value;
}

const waText = (p, bal) => {
  const biz = getSettings().business.name; const ur = getSettings().language === 'ur';
  if (ur) return `السلام علیکم ${p.name}،\n${biz} کے حساب کے مطابق آپ کے ذمے ${getSettings().currency} ${fmtNum(bal)} باقی ہیں۔ براہ کرم جلد ادائیگی کر دیں۔\nشکریہ`;
  return `Assalam o Alaikum ${p.name},\nAs per ${biz} records, ${getSettings().currency} ${fmtNum(bal)} is pending from you. Please clear it soon.\nThank you.`;
};

function statementRows(id) {
  let run = 0;
  return Calc.eventsOfParty(id).map((e) => {
    run += e.delta;
    return { date: e.date, label: e.opening ? 'Opening balance' : txnTitle(e.txn), sub: e.txn?.note || '', debit: e.delta > 0 ? e.delta : 0, credit: e.delta < 0 ? -e.delta : 0, balance: run };
  });
}

async function renderList(el) {
  const $el = $(el);
  const can = Auth.can('party.edit');
  const { get, pay } = Calc.receivablesPayables();
  const ag = Calc.aging('get');
  $el.html(`${UI.pageHeader('Parties', can ? '<button class="btn btn-primary btn-add"><i class="bi bi-plus-lg"></i>Add</button>' : '')}
    ${Auth.seesMoney() ? `<div class="tiles"><div class="tile good"><div class="stat-l"><i class="bi bi-arrow-down-circle"></i>Money to get</div><div class="stat-v money">${money(get)}</div>
      <div class="stat-s">${ag.total ? `0–7d ${fmtNum(ag.d7)} · 8–30d ${fmtNum(ag.d30)} · 30d+ ${fmtNum(ag.d30p)}` : 'Nobody owes you'}</div></div>
      <div class="tile bad"><div class="stat-l"><i class="bi bi-arrow-up-circle"></i>Money to pay</div><div class="stat-v money">${money(pay)}</div></div></div>` : ''}
    <div class="seg-tabs"><button class="active" data-f="all">All</button><button data-f="get">To get</button><button data-f="pay">To pay</button><button data-f="customer">Buyers</button><button data-f="supplier">Sellers</button></div>
    <input type="search" class="form-control mb-3 q" placeholder="Search name or phone…">
    <div class="list-card list"></div>`);
  let f = 'all';
  const draw = () => {
    const q = lc($el.find('.q').val());
    const list = S.all('parties').filter((p) => {
      const b = Calc.partyBalance(p.id);
      if (f === 'get' && b <= 0.5) return false;
      if (f === 'pay' && b >= -0.5) return false;
      if ((f === 'customer' || f === 'supplier') && p.type !== f && p.type !== 'both') return false;
      return !q || lc(`${p.name} ${p.phone}`).includes(q);
    }).sort((a, b) => Math.abs(Calc.partyBalance(b.id)) - Math.abs(Calc.partyBalance(a.id)) || a.name.localeCompare(b.name));
    pager($el.find('.list'), list, (p) => `<a class="list-row" href="#/parties/${encodeURIComponent(p.id)}"><span class="ico ${p.type === 'supplier' ? 'b' : 'g'}"><i class="bi bi-${typeIcon[p.type]}"></i></span>
      <div class="main"><div class="title">${esc(p.name)} ${p.active === false ? '<span class="pill">Inactive</span>' : ''}</div><div class="sub">${esc(p.phone || TYPES[p.type])}</div></div>
      <div class="end">${Auth.seesMoney() ? balanceText(Calc.partyBalance(p.id)) : ''}</div></a>`, 50,
    UI.emptyState('No parties yet', 'people', can ? '<button class="btn btn-primary btn-add">Add your first party</button>' : ''));
  };
  draw();
  $el.on('click', '.seg-tabs button', function () { f = this.dataset.f; $el.find('.seg-tabs button').removeClass('active'); $(this).addClass('active'); draw(); });
  $el.on('input', '.q', debounce(draw, 120));
  $el.on('click', '.btn-add', async () => { const p = await editParty(); if (p) location.hash = `#/parties/${p.id}`; });
}

async function renderDetail(el, id, setTitle) {
  const $el = $(el);
  const p = S.get('parties', id);
  if (!p) { $el.html(UI.pageHeader('Party', '', '#/parties') + UI.emptyState('Party not found', 'person-x')); return; }
  setTitle(p.name);
  const bal = Calc.partyBalance(id);
  const rows = statementRows(id);
  const canMoney = Auth.can('cash.add');
  $el.html(`${UI.pageHeader(p.name, `${Auth.can('party.edit') ? '<button class="btn btn-light btn-icon btn-edit" aria-label="Edit"><i class="bi bi-pencil"></i></button>' : ''}`, '#/parties', `${TYPES[p.type]}${p.phone ? ' · ' + p.phone : ''}`)}
    <div class="p-card"><div class="d-flex flex-wrap align-items-center gap-3">
      <div class="flex-grow-1"><div class="text-muted-2 small fw-bold">${bal > 0.5 ? 'They owe you' : bal < -0.5 ? 'You owe them' : 'Balance'}</div><div class="fs-2 fw-bold money ${bal > 0.5 ? 'text-pos' : bal < -0.5 ? 'text-neg' : ''}">${money(Math.abs(bal))}</div>
        <div class="small text-muted-2">${esc([p.address, p.note].filter(Boolean).join(' · '))}</div></div>
      <div class="d-flex gap-2 flex-wrap">
        ${canMoney ? `<button class="btn btn-success btn-recv"><i class="bi bi-box-arrow-in-down"></i>Receive</button><button class="btn btn-outline-primary btn-paid"><i class="bi bi-box-arrow-up"></i>Pay</button>` : ''}
        <button class="btn btn-light btn-share"><i class="bi bi-whatsapp"></i>Share</button><button class="btn btn-light btn-print"><i class="bi bi-printer"></i>PDF</button></div></div></div>
    ${p.active === false ? '<div class="alert alert-secondary">This party is inactive.</div>' : ''}
    <h2 class="sec-title"><i class="bi bi-journal-text"></i>Statement</h2>
    <div class="p-card p-0 overflow-hidden" id="stmt"></div>`);
  const tail = rows.slice(-100); // long histories show the latest 100 entries after the balance before them
  const before = tail.length && tail.length < rows.length ? tail[0].balance - (tail[0].debit - tail[0].credit) : 0;
  $el.find('#stmt').html(ledgerTable(tail, { opening: before, closing: bal, showOpening: tail.length < rows.length }));
  $el.on('click', '.btn-edit', async () => { await editParty(p); });
  const M = () => import('./money.js');
  $el.on('click', '.btn-recv', async () => (await M()).cashForm('receive', { partyId: id }));
  $el.on('click', '.btn-paid', async () => (await M()).cashForm('pay', { partyId: id }));
  $el.on('click', '.btn-print', () => printHTML(`<div class="pr-kv"><div>Party<b>${esc(p.name)}</b></div><div>Phone<b>${esc(p.phone || '-')}</b></div><div>Balance<b>${bal >= 0 ? 'To get' : 'To pay'} ${money(Math.abs(bal))}</b></div></div>${ledgerTable(rows, { closing: bal })}`, { title: `Statement: ${p.name}` }));
  $el.on('click', '.btn-share', async () => {
    const pick = await UI.actionSheet('Send on WhatsApp', [
      bal > 0.5 && { icon: 'bell', label: 'Payment reminder', sub: 'Politely ask for the pending amount', onClick: () => shareWhatsApp(waText(p, bal), p.phone) },
      { icon: 'journal-text', label: 'Last 10 entries', onClick: () => shareWhatsApp(`${getSettings().business.name}\n${p.name}\n` + rows.slice(-10).map((r) => `${r.date}  ${r.label}  ${r.debit ? '+' + fmtNum(r.debit) : '-' + fmtNum(r.credit)}`).join('\n') + `\nBalance: ${fmtNum(bal)}`, p.phone) },
    ]);
    return pick;
  });
}

export default {
  live: true,
  async render(el, { params, setTitle }) {
    if (params[0]) await renderDetail(el, params[0], setTitle); else await renderList(el);
  },
};
