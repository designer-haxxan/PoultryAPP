// Reusable view fragments: money, balances, transaction labels, date filters, ledger tables, pagers.
import { esc, fmtNum, fmtDate, fmtDay, today, monthStart, weekStart, fmtDec } from './utils.js';
import { getSettings } from './settings.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';

export const cur = () => getSettings().currency;
export const money = (n) => `${esc(cur())} ${fmtNum(n)}`;
export const signed = (n) => `${n < 0 ? '−' : ''}${money(Math.abs(n))}`;
export const moneyCls = (n) => (n > 0.5 ? 'text-pos' : n < -0.5 ? 'text-neg' : '');

// "To get Rs 5,000" / "To pay Rs 2,000" / "All clear" for a party balance (positive = they owe you).
export function balancePill(b) {
  if (b > 0.5) return `<span class="pill pill-ok">To get ${money(b)}</span>`;
  if (b < -0.5) return `<span class="pill pill-bad">To pay ${money(-b)}</span>`;
  return '<span class="pill">All clear</span>';
}
export function balanceText(b) {
  if (b > 0.5) return `<span class="text-pos">${money(b)}<small> to get</small></span>`;
  if (b < -0.5) return `<span class="text-neg">${money(-b)}<small> to pay</small></span>`;
  return `<span class="text-muted-2">${money(0)}</span>`;
}

export const KIND = {
  sale: { label: 'Sale', icon: 'cash-coin', cls: 'g' },
  purchase: { label: 'Purchase', icon: 'cart-plus', cls: 'b' },
  expense: { label: 'Expense', icon: 'receipt', cls: 'r' },
  receive: { label: 'Cash received', icon: 'box-arrow-in-down', cls: 'g' },
  pay: { label: 'Cash paid', icon: 'box-arrow-up', cls: 'r' },
  settle: { label: 'Settlement', icon: 'arrow-left-right', cls: 'p' },
  transfer: { label: 'Transfer', icon: 'arrow-left-right', cls: 't' },
  capital: { label: 'Partner money', icon: 'person-heart', cls: 'y' },
};
const CAT_ICON = { birds: 'egg-fried', eggs: 'egg', litter: 'bricks', bags: 'bag', chicks: 'emoji-smile', feed: 'basket2', medicine: 'capsule', fuel: 'fuel-pump', other: 'three-dots' };
export const txnIcon = (t) => CAT_ICON[t.saleType || t.purchaseType] || KIND[t.kind]?.icon || 'dot';

export const partyName = (id) => S.get('parties', id)?.name || '';
export const accountName = (id) => S.get('accounts', id)?.name || '';

// One-line description of a record, e.g. "Live birds · 1,250 kg" or "Feed · 100 bags"
export function txnTitle(t) {
  const d = t.details || {};
  switch (t.kind) {
    case 'sale':
      if (t.saleType === 'birds') return `${t.category || 'Live birds'} · ${fmtNum(d.kg)} kg${d.birds ? ` · ${fmtNum(d.birds)} birds` : ''}`;
      return `${t.category || 'Sale'}${t.qty ? ` · ${fmtDec(t.qty, 1)} ${t.unit || ''}` : ''}`;
    case 'purchase':
      if (t.purchaseType === 'feed') return `Feed · ${fmtDec(d.bags, 1)} bags${d.company ? ` · ${d.company}` : ''}`;
      if (t.purchaseType === 'chicks') return `Chicks · ${fmtNum(t.qty)}`;
      if (t.purchaseType === 'fuel') return `${d.fuel || 'Diesel'} · ${fmtDec(d.litres, 1)} ${d.fuel === 'Gas' ? 'kg' : 'L'}`;
      if (t.purchaseType === 'medicine') return `Medicine${d.lines?.length ? ` · ${d.lines.map((l) => l.name).filter(Boolean).slice(0, 2).join(', ')}${d.lines.length > 2 ? '…' : ''}` : ''}`;
      return `${t.category || 'Purchase'}${t.qty ? ` · ${fmtDec(t.qty, 1)} ${t.unit || ''}` : ''}`;
    case 'expense': {
      const emp = t.employeeId ? S.get('employees', t.employeeId)?.name : '';
      return `${t.category || 'Expense'}${emp ? ` · ${emp}` : ''}`;
    }
    case 'receive': return 'Cash received';
    case 'pay': return 'Cash paid';
    case 'settle': return `Settlement · ${partyName(t.fromPartyId)} → ${partyName(t.toPartyId)}`;
    case 'transfer': return `Transfer · ${accountName(t.fromAccountId)} → ${accountName(t.toAccountId)}`;
    case 'capital': return t.dir === 'out' ? 'Partner took money' : 'Partner put in money';
    default: return t.kind;
  }
}
export function txnSub(t) {
  const f = t.flockId ? S.get('flocks', t.flockId) : null;
  return [fmtDay(t.date), t.partyId ? partyName(t.partyId) : (t.kind === 'sale' ? 'Cash sale' : ''), f ? Calc.flockName(f) : '', t.note].filter(Boolean).join(' · ');
}
// Signed amount as shown in a register: money coming in is green, going out is red.
export function txnSigned(t) {
  const amt = t.amount || 0;
  if (t.kind === 'sale' || t.kind === 'receive') return amt;
  if (t.kind === 'capital') return t.dir === 'out' ? -amt : amt;
  if (t.kind === 'purchase' || t.kind === 'expense' || t.kind === 'pay') return -amt;
  return 0;
}
export function txnRow(t, { href = null } = {}) {
  const k = KIND[t.kind] || KIND.expense;
  const sgn = txnSigned(t);
  const due = (t.kind === 'sale' || t.kind === 'purchase' || t.kind === 'expense') && (t.amount || 0) - (t.paid || 0) > 0.5;
  return `<button type="button" class="list-row" data-txn="${esc(t.id)}"${href ? ` data-href="${esc(href)}"` : ''}>
    <span class="ico ${k.cls}"><i class="bi bi-${txnIcon(t)}"></i></span>
    <div class="main"><div class="title">${esc(txnTitle(t))}</div><div class="sub">${esc(txnSub(t))}</div></div>
    <div class="end"><span class="money ${sgn > 0 ? 'text-pos' : sgn < 0 ? 'text-neg' : ''}">${sgn < 0 ? '−' : ''}${fmtNum(Math.abs(t.amount || 0))}</span>${due ? `<small class="text-neg">Due ${fmtNum((t.amount || 0) - (t.paid || 0))}</small>` : ''}</div></button>`;
}

// ---------- period filter ----------
export const PERIODS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time']];
export function rangeFor(key) {
  if (key === 'today') return [today(), today()];
  if (key === 'week') return [weekStart(), today()];
  if (key === 'month') return [monthStart(), today()];
  return ['2000-01-01', '2999-12-31'];
}
export const periodChips = (active) => `<div class="chips">${PERIODS.map(([k, l]) => `<button type="button" class="chip ${k === active ? 'active' : ''}" data-period="${k}">${esc(l)}</button>`).join('')}</div>`;

// ---------- ledger table: rows [{date, label, ref, debit, credit, balance}] ----------
// labels: [word for positive balance, word for negative balance]; null for plain money (cash / bank accounts).
export function ledgerTable(rows, { opening = 0, closing = 0, labels = ['to get', 'to pay'], showOpening = true, debitLabel = 'Debit', creditLabel = 'Credit' } = {}) {
  const bal = (b) => (Math.abs(b) < 0.5 ? money(0) : !labels ? signed(b) : b > 0 ? `${money(b)} ${labels[0]}` : `${money(-b)} ${labels[1]}`);
  return `<div class="table-responsive"><table class="table table-sm table-report align-middle mb-0">
    <thead><tr><th>Date</th><th>Details</th><th class="num">${debitLabel}</th><th class="num">${creditLabel}</th><th class="num">Balance</th></tr></thead>
    <tbody>${showOpening ? `<tr><td colspan="4" class="text-muted-2">Opening balance</td><td class="num fw-bold">${bal(opening)}</td></tr>` : ''}
    ${rows.map((r) => `<tr><td class="text-nowrap">${fmtDate(r.date)}</td><td>${esc(r.label)}${r.sub ? `<div class="small text-muted-2">${esc(r.sub)}</div>` : ''}</td>
      <td class="num">${r.debit ? fmtNum(r.debit) : ''}</td><td class="num">${r.credit ? fmtNum(r.credit) : ''}</td><td class="num fw-bold">${bal(r.balance)}</td></tr>`).join('')
      || '<tr><td colspan="5" class="text-center text-muted-2 py-3">No entries in this period</td></tr>'}</tbody>
    <tfoot><tr><td colspan="4">Closing balance</td><td class="num">${bal(closing)}</td></tr></tfoot></table></div>`;
}

// Incremental "show more" list rendering (keeps the DOM small).
export function pager($container, items, rowFn, pageSize = 40, empty = '') {
  let shown = 0;
  const more = () => {
    const chunk = items.slice(shown, shown + pageSize); shown += chunk.length;
    $container.find('.pager-more').remove();
    $container.append(chunk.map(rowFn).join(''));
    if (shown < items.length) $container.append(`<button type="button" class="list-row pager-more">Show more (${items.length - shown} left)</button>`);
  };
  $container.empty();
  if (!items.length) { $container.html(empty); return; }
  $container.off('click.pager').on('click.pager', '.pager-more', more);
  more();
}

// Small flock label with the house, used in selects and lists
export const flockOption = (f) => `${Calc.flockName(f)}${f.status === 'closed' ? ' (closed)' : ''}`;
export function dayLabel(st) { return `Day ${st.day}${st.flock.type === 'layer' ? '' : ` of ${st.cycleDays}`}`; }
