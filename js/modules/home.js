// Home: what needs doing today, how the flocks are doing, and (for owners and partners) money at a glance.
import * as UI from '../core/ui.js';
import { esc, today, weekStart, monthStart, fmtNum, fmtDec, fmtDay, sum, dateLocale } from '../core/utils.js';
import { money, signed, moneyCls, periodChips } from '../core/views.js';
import { getSettings } from '../core/settings.js';
import { barChart, shareBars } from '../core/charts.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';
import { flockCard } from './flocks.js';

const $ = window.jQuery;
let period = 'month';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const money0 = (n) => money(Math.round(n));
const rangeOf = (p) => (p === 'today' ? [today(), today()] : p === 'week' ? [weekStart(), today()] : [monthStart(), today()]);
const monthName = (key) => new Date(`${key}-01T00:00:00`).toLocaleDateString(dateLocale(), { month: 'short' });

function tile(icon, label, value, sub = '', cls = '', href = '') {
  const inner = `<div class="stat-l"><i class="bi bi-${icon}"></i>${label}</div><div class="stat-v money">${value}</div>${sub ? `<div class="stat-s">${sub}</div>` : ''}`;
  return href ? `<a class="tile ${cls}" href="${href}">${inner}</a>` : `<div class="tile ${cls}">${inner}</div>`;
}

function hero(flocks, attn) {
  const u = Auth.user(); const s = getSettings();
  const alive = sum(flocks, (f) => Calc.flockStats(f.id).alive);
  const due = flocks.filter((f) => !Calc.flockStats(f.id).logged).length;
  const bad = attn.filter((a) => a.level === 'bad').length;
  const cash = Auth.seesMoney() ? Calc.totalCash() : null;
  return `<div class="hero"><img class="hero-art" src="icons/icon-192.png" alt="" aria-hidden="true">
    <div class="hero-hi">${greeting()}, ${esc(u?.name || '')}</div><h1>${esc(s.business.name || 'My farm')}</h1>
    ${flocks.length ? `<div class="hero-big">${fmtNum(alive)} <small style="font-size:1rem;font-weight:700">birds</small></div><div class="hero-sub">${flocks.length} running flock${flocks.length > 1 ? 's' : ''} · ${fmtDay(today())}</div>`
    : '<div class="hero-big" style="font-size:1.4rem">No running flock</div><div class="hero-sub">Start a flock when your chicks arrive</div>'}
    <div class="hero-pills">${due ? `<a class="hero-pill" href="#/daily"><i class="bi bi-journal-plus"></i>${due} log${due > 1 ? 's' : ''} to fill</a>` : flocks.length ? '<span class="hero-pill"><i class="bi bi-check2-circle"></i>Today\'s logs done</span>' : ''}
      ${bad ? `<a class="hero-pill bad" href="#attention"><i class="bi bi-exclamation-triangle"></i>${bad} urgent</a>` : ''}
      ${cash != null ? `<a class="hero-pill" href="#/accounts"><i class="bi bi-wallet2"></i>${money0(cash)}</a>` : ''}</div></div>`;
}

function quickActions() {
  const q = (icon, label, color, href, perm) => (perm === undefined || Auth.can(perm) ? `<a class="qa" href="${href}"><span class="ico ${color}"><i class="bi bi-${icon}"></i></span>${label}</a>` : '');
  const act = (icon, label, color, a, perm) => (Auth.can(perm) ? `<button type="button" class="qa" data-act="${a}"><span class="ico ${color}"><i class="bi bi-${icon}"></i></span>${label}</button>` : '');
  const html = [q('journal-check', 'Daily log', 'y', '#/daily', 'daily.edit'), act('cash-coin', 'Sell', 'g', 'sale', 'sale.add'), act('cart-plus', 'Buy', 'b', 'purchase', 'purchase.add'), act('receipt', 'Expense', 'r', 'expense', 'expense.add'),
    act('box-arrow-in-down', 'Received', 'g', 'receive', 'cash.add'), act('box-arrow-up', 'Paid', 'r', 'pay', 'cash.add'), q('shield-check', 'Health', 't', '#/health', 'health.edit'), q('graph-up-arrow', 'Rates', 'p', '#/rates', 'rates.edit')].join('');
  return html ? `<div class="qa-grid">${html}</div>` : '';
}

function askBanner() {
  return Auth.can('flock.view') ? `<a class="ask-banner" href="#/ask"><span class="ico"><i class="bi bi-chat-heart"></i></span><span class="tx"><b>Ask Munshi</b><small>Ask about your flocks and money in Roman Urdu</small></span><i class="bi bi-chevron-right"></i></a>` : '';
}

function attentionList(attn) {
  if (!attn.length) return Calc.activeFlocks().length ? '<div class="attn info"><i class="lead bi bi-emoji-smile"></i><span>All good. Nothing needs your attention right now.</span></div>' : '';
  const items = attn.slice(0, 6);
  return `<h2 class="sec-title" id="attention"><i class="bi bi-bell"></i>Needs attention${attn.length > items.length ? `<span class="link">${attn.length - items.length} more</span>` : ''}</h2>
    ${items.map((a) => `<a class="attn ${a.level}" href="${esc(a.href)}"><i class="lead bi ${esc(a.icon)}"></i><span>${esc(a.text)}</span><i class="go bi bi-chevron-right"></i></a>`).join('')}`;
}

function moneyBlock() {
  const rp = Calc.receivablesPayables(); const cash = Calc.totalCash();
  const [from, to] = rangeOf(period); const sm = Calc.periodSummary(from, to);
  const flow = Calc.cashFlowByMonth(6);
  const ag = Calc.aging('get');
  const rate = Calc.latestRate('broiler');
  return `<h2 class="sec-title"><i class="bi bi-wallet2"></i>Money</h2>
    <div class="tiles">${tile('arrow-down-left-circle', 'To get', money0(rp.get), 'from buyers', 'good', '#/parties?tab=get')}${tile('arrow-up-right-circle', 'To pay', money0(rp.pay), 'to suppliers', rp.pay > 0 ? 'bad' : '', '#/parties?tab=pay')}
      ${tile('wallet2', 'Cash and bank', money0(cash), '', 'blue', '#/accounts')}${rate ? tile('egg-fried', `Broiler rate ${esc(getSettings().city)}`, `Rs ${fmtNum(rate.value)}`, `${rate.change ? `${rate.change > 0 ? '▲' : '▼'} ${fmtNum(Math.abs(rate.change))} · ` : ''}${esc(fmtDay(rate.date))}`, '', '#/rates') : tile('graph-up-arrow', 'Market rate', '–', 'Add today\'s rate', '', '#/rates')}</div>
    <div class="p-card"><div class="d-flex align-items-center justify-content-between mb-2"><h2 class="mb-0"><i class="bi bi-calculator"></i>Profit</h2></div>
      <div class="period mb-3">${periodChips(period).replace(/<button[^>]*data-period="all"[^>]*>.*?<\/button>/, '')}</div>
      <div class="d-flex justify-content-between align-items-end mb-2"><div><div class="small text-muted-2 fw-bold">Sales − costs</div><div class="fs-2 fw-bold money ${moneyCls(sm.profit)}">${signed(Math.round(sm.profit))}</div></div>
        <div class="text-end small"><div class="text-pos fw-bold">Sales ${money0(sm.sales)}</div><div class="text-neg fw-bold">Costs ${money0(sm.spend)}</div></div></div>
      ${sm.cats.length ? shareBars(sm.cats.slice(0, 6), { fmt: (v) => fmtNum(v) }) : '<div class="text-muted-2 small">No sales or costs in this period.</div>'}
      <div class="small text-muted-2 mt-2">Counted when billed, not when paid. Costs without a flock are shared between running flocks in the flock reports.</div></div>
    <div class="p-card"><h2><i class="bi bi-bar-chart"></i>Money in and out, by month</h2>${barChart({ labels: flow.map((r) => monthName(r.key)), a: { name: 'In', color: 'var(--c-green)', data: flow.map((r) => r.in) }, b: { name: 'Out', color: 'var(--c-red)', data: flow.map((r) => r.out) } })}</div>
    ${ag.total > 0 ? `<div class="p-card"><h2><i class="bi bi-hourglass-split"></i>How old is the money you are owed?</h2>${shareBars([{ name: 'Up to 7 days', value: ag.d7 }, { name: '8 to 30 days', value: ag.d30 }, { name: 'Over 30 days', value: ag.d30p }].filter((r) => r.value > 0), { fmt: (v) => fmtNum(v), colors: ['var(--c-green)', 'var(--c-yolk)', 'var(--c-red)'] })}</div>` : ''}`;
}

export default {
  live: true,
  async render(el) {
    const $el = $(el);
    const flocks = Calc.activeFlocks(); const attn = Calc.attention();
    const canFlocks = Auth.can('flock.view');
    const empty = !S.scoped('flocks').length;
    $el.html(`${hero(flocks, attn)}${askBanner()}${quickActions()}
      ${attentionList(attn)}
      ${canFlocks ? `<h2 class="sec-title"><i class="bi bi-egg-fried"></i>Running flocks<a class="link" href="#/flocks">All flocks</a></h2>
        ${flocks.length ? flocks.map((f) => flockCard(f)).join('') : UI.emptyState(empty ? 'Welcome! Start your first flock to begin.' : 'No running flock right now.', 'egg', Auth.can('flock.edit') ? '<button class="btn btn-primary" data-act="flock"><i class="bi bi-plus-lg"></i>Start a flock</button>' : '')}` : ''}
      ${Auth.seesMoney() ? moneyBlock() : ''}<div style="height:8px"></div>`);
    $el.on('click', '[data-period]', function () { period = this.dataset.period; $el.find('[data-period]').removeClass('active'); $(this).addClass('active'); rerender(); });
    const rerender = () => document.dispatchEvent(new CustomEvent('data:changed'));
    $el.on('click', '[data-act]', async function () {
      const a = this.dataset.act;
      try {
        if (a === 'flock') return (await import('./flocks.js')).startFlock();
        const M = await import('./money.js');
        if (a === 'sale') M.saleForm(); else if (a === 'purchase') M.purchasePicker(); else if (a === 'expense') M.expenseForm(); else M.cashForm(a);
      } catch (e) { UI.toastError(e); }
    });
    $el.on('click', 'a[href="#attention"]', (e) => { e.preventDefault(); document.getElementById('attention')?.scrollIntoView({ behavior: 'smooth' }); });
  },
};
