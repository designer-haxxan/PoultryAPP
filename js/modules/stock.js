// Stock: feed, fuel and medicine worked out from what you bought and what the daily logs say was used.
import * as UI from '../core/ui.js';
import { esc, today, fmtDate, fmtNum, fmtDec, sum, groupBy } from '../core/utils.js';
import { money, txnRow } from '../core/views.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';
import { purchaseForm, openTxn } from './money.js';

const $ = window.jQuery;

function feedCompanies() {
  const rows = S.scoped('txns').filter((t) => t.kind === 'purchase' && t.purchaseType === 'feed' && t.details?.bags);
  const by = groupBy(rows, (t) => t.details.company || 'Not recorded');
  return [...by].map(([name, list]) => {
    const bags = sum(list, (t) => t.details.bags); const total = sum(list, (t) => t.amount);
    const last = list.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
    return { name, bags, avg: bags ? total / bags : 0, last: last.rate, lastDate: last.date };
  }).sort((a, b) => b.bags - a.bags);
}

export default {
  live: true,
  async render(el) {
    const $el = $(el); const lv = Calc.stockLevels(); const canBuy = Auth.can('purchase.add'); const showMoney = Auth.seesMoney();
    const f = lv.feed; const days = f.daysLeft;
    const feedCls = !f.perDay ? '' : days < 2 ? 'bad' : days < 4 ? 'warn' : 'good';
    const buys = (type) => S.scoped('txns').filter((t) => t.kind === 'purchase' && t.purchaseType === type).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
    const cos = showMoney ? feedCompanies() : [];
    const used = Calc.activeFlocks().map((fl) => ({ fl, st: Calc.flockStats(fl.id) })).filter((x) => x.st.feedBags > 0);
    $el.html(`${UI.pageHeader('Stock', canBuy ? '<button class="btn btn-primary btn-buy-feed"><i class="bi bi-plus-lg"></i>Buy feed</button>' : '')}
      <div class="tiles">
        <div class="tile ${feedCls}"><div class="stat-l"><i class="bi bi-basket2"></i>Feed left</div><div class="stat-v">${fmtDec(Math.max(0, f.left), 1)} <small>bags</small></div>
          <div class="stat-s">${f.perDay ? `Lasts about ${fmtDec(Math.max(0, days), 1)} day(s) at ${fmtDec(f.perDay, 1)} bags a day` : 'Fill the daily log to see how long it lasts'}</div></div>
        <div class="tile blue"><div class="stat-l"><i class="bi bi-fuel-pump"></i>Fuel left</div><div class="stat-v">${fmtDec(Math.max(0, lv.fuel.left), 1)} <small>L</small></div><div class="stat-s">${fmtDec(lv.fuel.in, 0)} bought · ${fmtDec(lv.fuel.used, 0)} used</div></div></div>
      ${f.left < 0 ? '<div class="attn warn"><i class="lead bi bi-info-circle"></i><span>Feed used is more than feed bought. Add the missing feed purchases so the stock is right.</span></div>' : ''}
      <div class="p-card"><h2><i class="bi bi-basket2"></i>Feed</h2>
        <div class="kv"><span>Bought</span><b>${fmtDec(f.in, 1)} bags</b></div><div class="kv"><span>Used (from daily logs)</span><b>${fmtDec(f.used, 1)} bags</b></div><div class="kv"><span>Left</span><b>${fmtDec(f.left, 1)} bags</b></div>
        ${showMoney ? `<div class="kv"><span>Total spent on feed</span><b>${money(Math.round(lv.feedSpend))}</b></div>` : ''}
        ${used.length ? `<div class="small text-muted-2 mt-2 fw-bold">Used by flock</div>${used.map(({ fl, st }) => `<div class="kv"><span>${esc(Calc.flockName(fl))}</span><span>${fmtDec(st.feedBags, 1)} bags${st.feedPerBirdG ? ` · ${fmtNum(st.feedPerBirdG)} g/bird today` : ''}</span></div>`).join('')}` : ''}</div>
      ${cos.length ? `<div class="p-card"><h2><i class="bi bi-building"></i>Feed price by company</h2><div class="table-responsive"><table class="table table-sm table-report mb-0"><thead><tr><th>Company</th><th class="num">Bags</th><th class="num">Avg / bag</th><th class="num">Last</th></tr></thead><tbody>
        ${cos.map((c) => `<tr><td>${esc(c.name)}</td><td class="num">${fmtDec(c.bags, 1)}</td><td class="num">${fmtNum(c.avg)}</td><td class="num">${fmtNum(c.last)}<div class="small text-muted-2">${fmtDate(c.lastDate)}</div></td></tr>`).join('')}</tbody></table></div></div>` : ''}
      <div class="p-card"><div class="d-flex align-items-center mb-2"><h2 class="mb-0"><i class="bi bi-capsule"></i>Medicines and vaccines</h2>${canBuy ? '<button class="btn btn-sm btn-light ms-auto btn-buy-med"><i class="bi bi-plus-lg"></i>Buy</button>' : ''}</div>
        ${lv.meds.length ? `<div class="table-responsive"><table class="table table-sm table-report mb-0"><thead><tr><th>Name</th><th class="num">Bought</th><th class="num">Used</th><th class="num">Left</th></tr></thead><tbody>
        ${lv.meds.map((m) => `<tr><td>${esc(m.name)}</td><td class="num">${fmtDec(m.bought, 1)}</td><td class="num">${fmtDec(m.used, 1)}</td><td class="num fw-bold ${m.left <= 0 ? 'text-neg' : ''}">${fmtDec(m.left, 1)} <small class="text-muted-2">${esc(m.unit)}</small></td></tr>`).join('')}</tbody></table></div>`
    : '<div class="text-muted-2 small">Nothing yet. Add medicine when you buy it, and write what you give in the daily log.</div>'}
        ${showMoney && lv.medSpend ? `<div class="kv mt-2"><span>Total spent on medicine</span><b>${money(Math.round(lv.medSpend))}</b></div>` : ''}</div>
      ${showMoney ? `<h2 class="sec-title"><i class="bi bi-clock-history"></i>Recent feed purchases</h2><div class="list-card mb-3">${buys('feed').map((t) => txnRow(t)).join('') || UI.emptyState('No feed bought yet', 'basket2')}</div>
        <h2 class="sec-title"><i class="bi bi-clock-history"></i>Recent fuel purchases</h2><div class="list-card mb-4">${buys('fuel').map((t) => txnRow(t)).join('') || UI.emptyState('No fuel bought yet', 'fuel-pump')}</div>` : ''}
      <div class="small text-muted-2 mb-4">Stock is worked out for you: bought minus used in the daily log. If it drifts from what is really in the store, add the missing purchase or log entry.</div>`);
    $el.on('click', '.btn-buy-feed', () => purchaseForm({ type: 'feed' }));
    $el.on('click', '.btn-buy-med', () => purchaseForm({ type: 'medicine' }));
    $el.on('click', '[data-txn]', function () { openTxn(this.dataset.txn); });
  },
};
