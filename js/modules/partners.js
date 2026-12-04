// Partners: who put money in, who took money out, and each partner's share of the profit from closed flocks.
import * as UI from '../core/ui.js';
import { esc, today, clean, fmtDate, fmtNum, fmtDec, sum } from '../core/utils.js';
import { money, signed, moneyCls, txnRow } from '../core/views.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';
import { accountField, dateRow, openTxn } from './money.js';

const $ = window.jQuery;

export async function partnerForm(p = null) {
  Auth.require('partner.edit');
  return UI.formModal({
    title: p ? 'Edit partner' : 'New partner', submitLabel: 'Save partner',
    body: `<div class="row g-3">${UI.field('Name', UI.input('name', p?.name, { attrs: 'maxlength="50"' }))}${UI.field('Phone', UI.input('phone', p?.phone, { type: 'tel' }), { cls: 'col-6' })}
      ${UI.field('Share of profit (%)', UI.numInput('sharePct', p?.sharePct), { cls: 'col-6' })}
      ${UI.field('Shares profit from flocks closed since', UI.input('since', p?.since || today(), { type: 'date' }), { hint: 'Older flocks are not counted in this partner\'s share.' })}
      ${UI.field('Note', UI.input('note', p?.note))}</div>`,
    onSubmit: async (v) => {
      const name = clean(v.name, 50); if (!name) throw new Error('Enter the name.');
      const pct = UI.val(v.sharePct); if (pct < 0 || pct > 100) throw new Error('The share must be between 0 and 100.');
      return S.save('partners', { ...(p || {}), name, phone: clean(v.phone, 30), sharePct: pct, since: v.since || today(), note: clean(v.note, 200), farmId: p?.farmId || S.writeFarmId() });
    },
  });
}

export async function capitalForm(p, dir) {
  Auth.require('partner.edit');
  const accounts = S.all('accounts').filter((a) => a.active !== false && a.type !== 'munshi');
  if (!accounts.length) { UI.toast('Add a cash or bank account first.', 'info'); return null; }
  return UI.formModal({
    title: dir === 'out' ? `${p.name} took money` : `${p.name} put in money`, submitLabel: 'Save',
    body: `<div class="row g-3">${UI.field('Amount', UI.numInput('amount', '', { cls: 'fs-4' }))}${accountField('accountId', accounts[0].id, dir === 'out' ? 'Taken from' : 'Put into')}${dateRow()}${UI.field('Note', UI.input('note', ''))}</div>`,
    onSubmit: async (v) => {
      const amount = Math.round(UI.val(v.amount)); if (amount <= 0) throw new Error('Enter the amount.');
      return S.save('txns', { kind: 'capital', dir, partnerId: p.id, accountId: v.accountId, amount, date: v.date || today(), note: clean(v.note, 200), farmId: S.writeFarmId() });
    },
  });
}

function renderList(el) {
  const $el = $(el); const list = S.scoped('partners');
  const rows = list.map((p) => Calc.partnerLedger(p.id)).filter(Boolean);
  const totalPut = sum(rows, (r) => r.put - r.took);
  $el.html(`${UI.pageHeader('Partners', Auth.can('partner.edit') ? '<button class="btn btn-primary btn-new"><i class="bi bi-plus-lg"></i>Partner</button>' : '')}
    ${rows.length ? `<div class="tiles"><div class="tile"><div class="stat-l">Money put in, net</div><div class="stat-v money">${money(Math.round(totalPut))}</div></div><div class="tile"><div class="stat-l">Total share given</div><div class="stat-v">${fmtDec(sum(rows, (r) => r.partner.sharePct), 0)}%</div><div class="stat-s">${sum(rows, (r) => r.partner.sharePct) > 100 ? 'More than 100%. Check the shares.' : 'of the profit'}</div></div></div>
      <div class="list-card">${rows.map((r) => `<a class="list-row" href="#/partners/${esc(r.partner.id)}"><span class="ico y"><i class="bi bi-person-heart"></i></span><div class="main"><div class="title">${esc(r.partner.name)}</div>
        <div class="sub">${fmtDec(r.partner.sharePct, 1)}% share · put in ${money(Math.round(r.put))}${r.took ? ` · took ${money(Math.round(r.took))}` : ''}</div></div><div class="end"><span class="money ${moneyCls(r.balance)}">${signed(Math.round(r.balance))}</span><small>balance</small></div></a>`).join('')}</div>`
    : UI.emptyState('No partners. Add a partner if someone shares the investment and profit of your farm.', 'person-heart', Auth.can('partner.edit') ? '<button class="btn btn-primary btn-new">Add partner</button>' : '')}`);
  $el.on('click', '.btn-new', () => partnerForm());
}

function renderDetail(el, id, setTitle) {
  const $el = $(el); const lg = Calc.partnerLedger(id);
  if (!lg) { $el.html(UI.emptyState('Partner not found', 'question-circle', '<a class="btn btn-primary" href="#/partners">Back</a>')); return; }
  const p = lg.partner; setTitle(p.name); const canEdit = Auth.can('partner.edit');
  $el.html(`${UI.pageHeader(p.name, canEdit ? '<button class="btn btn-light btn-icon btn-menu" aria-label="More"><i class="bi bi-three-dots-vertical"></i></button>' : '', '#/partners', `${fmtDec(p.sharePct, 1)}% of the profit${p.phone ? ` · ${p.phone}` : ''}`)}
    <div class="tiles"><div class="tile"><div class="stat-l">Put in</div><div class="stat-v money">${money(Math.round(lg.put))}</div></div><div class="tile"><div class="stat-l">Taken out</div><div class="stat-v money">${money(Math.round(lg.took))}</div></div>
      <div class="tile ${lg.profitShare >= 0 ? 'good' : 'bad'}"><div class="stat-l">Profit share</div><div class="stat-v money">${signed(Math.round(lg.profitShare))}</div><div class="stat-s">from ${lg.shares.length} closed flock(s)</div></div>
      <div class="tile ${lg.balance >= 0 ? 'good' : 'bad'}"><div class="stat-l">Balance with partner</div><div class="stat-v money">${signed(Math.round(lg.balance))}</div><div class="stat-s">put in − taken + profit share</div></div></div>
    ${canEdit ? '<div class="d-flex gap-2 mb-3"><button class="btn btn-primary flex-grow-1 cap-in"><i class="bi bi-box-arrow-in-down"></i>Put in money</button><button class="btn btn-light flex-grow-1 cap-out"><i class="bi bi-box-arrow-up"></i>Took money</button></div>' : ''}
    ${lg.shares.length ? `<h2 class="sec-title"><i class="bi bi-pie-chart"></i>Profit from closed flocks</h2><div class="list-card mb-3">${lg.shares.map((s) => `<a class="list-row" href="#/flocks/${esc(s.flock.id)}"><span class="ico g"><i class="bi bi-egg-fried"></i></span><div class="main"><div class="title">${esc(Calc.flockName(s.flock))}</div><div class="sub">Closed ${fmtDate(s.flock.closedDate)} · flock profit ${money(Math.round(s.profit))}</div></div><span class="money ${moneyCls(s.share)}">${signed(Math.round(s.share))}</span></a>`).join('')}</div>` : ''}
    <h2 class="sec-title"><i class="bi bi-list-ul"></i>Money in and out</h2><div class="list-card mb-4">${lg.caps.slice().sort((a, b) => b.date.localeCompare(a.date)).map((t) => txnRow(t)).join('') || UI.emptyState('No entries yet', 'inbox')}</div>`);
  $el.on('click', '.cap-in', () => capitalForm(p, 'in')); $el.on('click', '.cap-out', () => capitalForm(p, 'out'));
  $el.on('click', '[data-txn]', function () { openTxn(this.dataset.txn); });
  $el.on('click', '.btn-menu', () => UI.actionSheet(p.name, [
    { icon: 'pencil', label: 'Edit partner', onClick: () => partnerForm(S.get('partners', id)) },
    { icon: 'trash', label: 'Delete partner', danger: true, onClick: async () => {
      if (S.all('txns').some((t) => t.partnerId === id)) return UI.toast('This partner has money entries. Delete those entries first.', 'warning');
      if (await UI.confirmDialog('Delete this partner?', { okLabel: 'Delete', okClass: 'btn-danger' })) { await S.remove('partners', id); location.hash = '#/partners'; }
    } },
  ]));
}

export default { live: true, async render(el, { params, setTitle }) { if (params[0]) renderDetail(el, params[0], setTitle); else renderList(el); } };
