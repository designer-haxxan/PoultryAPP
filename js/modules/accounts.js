// Accounts: cash in hand, bank accounts and munshi cash, with transfers and a ledger for each.
import * as UI from '../core/ui.js';
import { esc, today, clean, fmtDate, fmtNum, sum, toCSV, downloadFile } from '../core/utils.js';
import { money, signed, moneyCls, ledgerTable, txnTitle, txnSub, periodChips, rangeFor, partyName } from '../core/views.js';
import { printHTML } from '../core/share.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';
import { openTxn } from './money.js';

const $ = window.jQuery;
const TYPES = { cash: ['Cash in hand', 'cash-stack', 'g'], bank: ['Bank account', 'bank', 'b'], munshi: ['Munshi cash', 'person-badge', 'y'] };

export async function accountForm(a = null) {
  Auth.require('money.edit');
  return UI.formModal({
    title: a ? 'Edit account' : 'New account', submitLabel: 'Save account',
    body: `<div class="row g-3">${UI.field('Type', UI.seg('type', Object.entries(TYPES).map(([k, v]) => ({ value: k, label: v[0] })), a?.type || 'bank'))}
      ${UI.field('Name', UI.input('name', a?.name, { ph: 'e.g. HBL account, Munshi Ali', attrs: 'maxlength="50"' }))}
      <div class="col-12 bank-only">${UI.field('Account no. / branch (optional)', UI.input('details', a?.details), { cls: 'col-12' })}</div>
      ${UI.field('Money in it at the start', UI.numInput('opening', a?.openingBalance), { cls: 'col-6', hint: 'Use a minus for an overdraft.' })}${UI.field('As on', UI.input('openingDate', a?.openingDate || today(), { type: 'date' }), { cls: 'col-6' })}
      ${a ? `<div class="col-12"><label class="form-check d-flex gap-2"><input type="checkbox" class="form-check-input" name="active" value="1" ${a.active !== false ? 'checked' : ''}>Active</label></div>` : ''}</div>`,
    onShown($el) { const sync = () => $el.find('.bank-only').toggleClass('d-none', $el.find('[name=type]:checked').val() !== 'bank'); $el.on('change', '[name=type]', sync); sync(); },
    onSubmit: async (v) => {
      const name = clean(v.name, 50); if (!name) throw new Error('Enter the account name.');
      if (S.all('accounts').some((x) => x.id !== a?.id && x.name.toLowerCase() === name.toLowerCase())) throw new Error('An account with this name already exists.');
      return S.save('accounts', { ...(a || {}), name, type: v.type, details: clean(v.details, 80), openingBalance: Math.round(UI.val(v.opening)), openingDate: v.openingDate || today(), active: a ? !!v.active : true });
    },
  });
}

export async function transferForm({ from = null } = {}) {
  Auth.require('cash.add');
  const list = S.all('accounts').filter((a) => a.active !== false);
  if (list.length < 2) { UI.toast('Add a second account first (bank or munshi cash).', 'info'); return null; }
  const opts = (sel) => list.map((a) => `<option value="${esc(a.id)}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)} (${fmtNum(Calc.accountBalance(a.id))})</option>`).join('');
  return UI.formModal({
    title: 'Move money between accounts', submitLabel: 'Save transfer',
    body: `<div class="row g-3">${UI.field('From', `<select name="from" class="form-select">${opts(from || list[0].id)}</select>`)}${UI.field('To', `<select name="to" class="form-select">${opts(list.find((a) => a.id !== (from || list[0].id)).id)}</select>`)}
      ${UI.field('Amount', UI.numInput('amount', '', { cls: 'fs-4' }))}${UI.field('Date', UI.input('date', today(), { type: 'date' }), { cls: 'col-6' })}${UI.field('Note', UI.input('note', ''), { cls: 'col-6' })}</div>`,
    onSubmit: async (v) => {
      if (v.from === v.to) throw new Error('Choose two different accounts.');
      const amount = Math.round(UI.val(v.amount)); if (amount <= 0) throw new Error('Enter the amount.');
      return S.save('txns', { kind: 'transfer', date: v.date || today(), fromAccountId: v.from, toAccountId: v.to, amount, note: clean(v.note, 120), farmId: S.writeFarmId() });
    },
  });
}

function renderList(el) {
  const $el = $(el); const list = S.all('accounts').sort((a, b) => (a.active === false) - (b.active === false) || a.name.localeCompare(b.name));
  const total = Calc.totalCash(); const canEdit = Auth.can('money.edit'); const canMove = Auth.can('cash.add');
  const group = (type) => list.filter((a) => a.type === type);
  const row = (a) => { const b = Calc.accountBalance(a.id); return `<a class="list-row" href="#/accounts/${esc(a.id)}"><span class="ico ${TYPES[a.type][2]}"><i class="bi bi-${TYPES[a.type][1]}"></i></span>
    <div class="main"><div class="title">${esc(a.name)}${a.active === false ? ' <span class="pill">Inactive</span>' : ''}</div><div class="sub">${esc(a.details || TYPES[a.type][0])}</div></div><div class="end"><span class="money ${moneyCls(b)}">${signed(b)}</span></div></a>`; };
  $el.html(`${UI.pageHeader('Cash and banks', `${canEdit ? '<button class="btn btn-primary btn-new"><i class="bi bi-plus-lg"></i>Account</button>' : ''}`)}
    <div class="tiles"><div class="tile good"><div class="stat-l"><i class="bi bi-wallet2"></i>Total cash and bank</div><div class="stat-v money">${money(Math.round(total))}</div><div class="stat-s">Munshi cash is counted separately</div></div>
      ${canMove ? '<button class="tile btn-transfer text-start border-0" style="cursor:pointer"><div class="stat-l"><i class="bi bi-arrow-left-right"></i>Move money</div><div class="stat-v" style="font-size:1.05rem">Between accounts</div><div class="stat-s">Bank deposit, cash to munshi…</div></button>' : ''}</div>
    ${Object.keys(TYPES).map((t) => (group(t).length ? `<h2 class="sec-title"><i class="bi bi-${TYPES[t][1]}"></i>${TYPES[t][0]}</h2><div class="list-card">${group(t).map(row).join('')}</div>` : '')).join('')}
    ${list.length ? '' : UI.emptyState('No accounts yet', 'wallet2')}`);
  $el.on('click', '.btn-new', () => accountForm());
  $el.on('click', '.btn-transfer', () => transferForm());
}

function renderDetail(el, id, setTitle) {
  const $el = $(el); const a = S.get('accounts', id);
  if (!a) { $el.html(UI.emptyState('Account not found', 'question-circle', '<a class="btn btn-primary" href="#/accounts">Back</a>')); return; }
  setTitle(a.name);
  const canEdit = Auth.can('money.edit'); let period = 'month';
  const rowsAll = () => { let bal = 0; return Calc.eventsOfAccount(id).map((e) => { bal += e.delta; return { date: e.date, label: e.opening ? 'Opening balance' : txnTitle(e.txn), sub: e.opening ? '' : [e.txn.partyId ? partyName(e.txn.partyId) : '', e.txn.note].filter(Boolean).join(' · '), debit: e.delta > 0 ? e.delta : 0, credit: e.delta < 0 ? -e.delta : 0, balance: bal, txn: e.txn }; }); };
  const draw = () => {
    const [from, to] = rangeFor(period); const all = rowsAll(); const closing = all.length ? all[all.length - 1].balance : 0;
    const tail = all.filter((r) => r.date >= from && r.date <= to); const before = all.filter((r) => r.date < from).slice(-1)[0]?.balance || 0;
    $el.html(`${UI.pageHeader(a.name, canEdit ? '<button class="btn btn-light btn-icon btn-menu" aria-label="More"><i class="bi bi-three-dots-vertical"></i></button>' : '', '#/accounts', TYPES[a.type][0])}
      <div class="tiles"><div class="tile ${closing >= 0 ? 'good' : 'bad'}"><div class="stat-l">Balance</div><div class="stat-v money">${signed(Math.round(closing))}</div></div>
        ${Auth.can('cash.add') ? '<button class="tile btn-transfer text-start border-0" style="cursor:pointer"><div class="stat-l"><i class="bi bi-arrow-left-right"></i>Move money</div><div class="stat-v" style="font-size:1.05rem">From this account</div></button>' : ''}</div>
      <div class="period mb-3">${periodChips(period)}</div>
      <div class="p-card" style="padding:6px">${ledgerTable(tail, { opening: before, closing: tail.length ? tail[tail.length - 1].balance : before, labels: null, showOpening: tail.length < all.length, debitLabel: 'In', creditLabel: 'Out' })}</div>
      <div class="d-flex gap-2 mb-4"><button class="btn btn-light btn-sm btn-csv"><i class="bi bi-file-earmark-spreadsheet"></i>Excel (CSV)</button><button class="btn btn-light btn-sm btn-pdf"><i class="bi bi-file-earmark-pdf"></i>PDF</button></div>`);
    $el.off('.acct').on('click.acct', '[data-period]', function () { period = this.dataset.period; draw(); });
    $el.on('click.acct', '.btn-transfer', () => transferForm({ from: id }));
    $el.on('click.acct', '.btn-csv', () => downloadFile(`${a.name}-${today()}.csv`, toCSV([['Date', 'Details', 'In', 'Out', 'Balance'], ...tail.map((r) => [r.date, r.label, r.debit || '', r.credit || '', r.balance])]), 'text/csv'));
    $el.on('click.acct', '.btn-pdf', () => printHTML(ledgerTable(tail, { opening: before, closing: tail.length ? tail[tail.length - 1].balance : before, labels: null, showOpening: tail.length < all.length, debitLabel: 'In', creditLabel: 'Out' }), { title: `Account: ${a.name}` }));
    $el.on('click.acct', '.btn-menu', () => UI.actionSheet(a.name, [
      { icon: 'pencil', label: 'Edit account', onClick: () => accountForm(S.get('accounts', id)) },
      { icon: 'trash', label: 'Delete account', danger: true, onClick: async () => {
        if (!await UI.confirmDialog('Delete this account? You can only delete an account with no entries.', { okLabel: 'Delete', okClass: 'btn-danger' })) return;
        try { await S.removeAccount(id); UI.toast('Deleted'); location.hash = '#/accounts'; } catch (e) { UI.toastError(e); }
      } },
    ]));
  };
  draw();
}

export default {
  live: true,
  async render(el, { params, setTitle }) { if (params[0]) renderDetail(el, params[0], setTitle); else renderList(el); },
};
