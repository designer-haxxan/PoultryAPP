// Reports hub: each report is a table you can read on screen, save as PDF or open in Excel (CSV).
import * as UI from '../core/ui.js';
import { esc, today, addDays, monthStart, daysBetween, fmtDate, fmtNum, fmtDec, fmtPct, sum, groupBy, toCSV, downloadFile, dateLocale } from '../core/utils.js';
import { money } from '../core/views.js';
import { EGG_FIELDS } from '../core/consts.js';
import { printHTML } from '../core/share.js';
import * as Auth from '../services/auth.js';
import * as S from '../services/store.js';
import * as Calc from '../services/calc.js';

const $ = window.jQuery;

const PERIODS = [['month', 'This month'], ['last', 'Last month'], ['q', 'Last 3 months'], ['year', 'This year'], ['all', 'All time']];
function range(key) {
  const t = today();
  if (key === 'month') return [monthStart(), t];
  if (key === 'last') { const e = addDays(monthStart(), -1); return [`${e.slice(0, 7)}-01`, e]; }
  if (key === 'q') return [addDays(t, -90), t];
  if (key === 'year') return [`${t.slice(0, 4)}-01-01`, t];
  return ['2000-01-01', '2999-12-31'];
}
const mlabel = (k) => new Date(`${k}-01T00:00:00`).toLocaleDateString(dateLocale(), { month: 'short', year: '2-digit' });
const inRange = (d, [a, b]) => d >= a && d <= b;
const txns = (kind, r) => S.scoped('txns').filter((t) => t.kind === kind && inRange(t.date, r)).sort((a, b) => a.date.localeCompare(b.date));
const pname = (id) => S.get('parties', id)?.name || '';
const due = (t) => (t.amount || 0) - (t.paid || 0);
const flockPick = (layerOnly) => S.scoped('flocks').filter((f) => !layerOnly || Calc.isLayer(f)).sort((a, b) => b.placedDate.localeCompare(a.placedDate));

// Column kinds: text, date, num (whole), dec (1 decimal), dec2, pct, money
const REPORTS = [
  { id: 'pnl', title: 'Profit and loss', icon: 'calculator', desc: 'Sales against costs for a period', period: true,
    build: (c) => {
      const sales = txns('sale', c.r); const costs = S.scoped('txns').filter((t) => (t.kind === 'purchase' || t.kind === 'expense') && inRange(t.date, c.r));
      const g = (list) => [...groupBy(list, (t) => t.category || 'Other')].map(([k, l]) => [k, sum(l, (t) => t.amount)]).sort((a, b) => b[1] - a[1]);
      const ts = sum(sales, (t) => t.amount); const tc = sum(costs, (t) => t.amount);
      return { cols: [['Item', 'text'], ['Amount', 'money']], rows: [['SALES', ''], ...g(sales), ['Total sales', ts], ['COSTS', ''], ...g(costs), ['Total costs', tc], ['PROFIT', ts - tc]], bold: ['SALES', 'COSTS', 'Total sales', 'Total costs', 'PROFIT'],
        summary: [['Sales', money(ts)], ['Costs', money(tc)], ['Profit', money(ts - tc)], ['Margin', ts ? fmtPct(((ts - tc) / ts) * 100) : '–']] };
    } },
  { id: 'flocks', title: 'Flock comparison', icon: 'egg-fried', desc: 'Every flock side by side: deaths, FCR, profit',
    build: () => {
      const rows = Calc.flockRows().map(({ f, fin, st }) => [Calc.flockName(f), f.placedDate, f.status === 'closed' ? 'Closed' : 'Running', st.placed, st.mortality, st.fcr || '', st.avgKg || '', st.epef || '', fin.revenue, fin.totalCost, fin.profit, st.soldKg ? fin.profitPerKg : '']);
      return { cols: [['Flock', 'text'], ['Arrival', 'date'], ['Status', 'text'], ['Birds', 'num'], ['Died %', 'dec'], ['FCR', 'dec2'], ['Avg kg', 'dec2'], ['EPEF', 'num'], ['Sales', 'money'], ['Cost', 'money'], ['Profit', 'money'], ['Profit/kg', 'dec']], rows };
    } },
  { id: 'sales', title: 'Sales', icon: 'cash-coin', desc: 'Every sale with buyer, weight, rate and what is still due', period: true,
    build: (c) => { const l = txns('sale', c.r);
      return { cols: [['Date', 'date'], ['Buyer', 'text'], ['Item', 'text'], ['Qty', 'dec'], ['Rate', 'dec'], ['Amount', 'money'], ['Received', 'money'], ['Due', 'money']],
        rows: l.map((t) => [t.date, pname(t.partyId) || 'Cash sale', t.category, t.qty || '', t.rate || '', t.amount, t.paid || 0, due(t)]),
        foot: ['Total', '', '', '', '', sum(l, (t) => t.amount), sum(l, (t) => t.paid), sum(l, due)], summary: [['Sales', money(sum(l, (t) => t.amount))], ['Still due', money(sum(l, due))], ['Entries', fmtNum(l.length)]] }; } },
  { id: 'purchases', title: 'Purchases', icon: 'cart', desc: 'Everything bought: feed, medicine, chicks, fuel', period: true,
    build: (c) => { const l = txns('purchase', c.r);
      return { cols: [['Date', 'date'], ['Seller', 'text'], ['Item', 'text'], ['Qty', 'dec'], ['Unit', 'text'], ['Amount', 'money'], ['Paid', 'money'], ['Due', 'money']],
        rows: l.map((t) => [t.date, pname(t.partyId) || 'Cash', t.category, t.qty || '', t.unit || '', t.amount, t.paid || 0, due(t)]),
        foot: ['Total', '', '', '', '', sum(l, (t) => t.amount), sum(l, (t) => t.paid), sum(l, due)], summary: [['Purchases', money(sum(l, (t) => t.amount))], ['Still to pay', money(sum(l, due))]] }; } },
  { id: 'suppliers', title: 'Suppliers: what you bought', icon: 'truck', desc: 'Total bought and still owed, supplier by supplier', period: true,
    build: (c) => { const l = txns('purchase', c.r); const by = [...groupBy(l, (t) => pname(t.partyId) || 'Cash purchases')].map(([k, x]) => [k, x.length, sum(x, (t) => t.amount), sum(x, (t) => t.paid), sum(x, due), x[x.length - 1].date]).sort((a, b) => b[2] - a[2]);
      return { cols: [['Supplier', 'text'], ['Bills', 'num'], ['Bought', 'money'], ['Paid', 'money'], ['Still owed', 'money'], ['Last bill', 'date']], rows: by, foot: ['Total', sum(by, (r) => r[1]), sum(by, (r) => r[2]), sum(by, (r) => r[3]), sum(by, (r) => r[4]), ''] }; } },
  { id: 'customers', title: 'Customers: what you sold', icon: 'people', desc: 'Sales and money still to get, buyer by buyer', period: true,
    build: (c) => { const l = txns('sale', c.r); const by = [...groupBy(l, (t) => pname(t.partyId) || 'Cash sales')].map(([k, x]) => [k, x.length, sum(x, (t) => t.amount), sum(x, (t) => t.paid), sum(x, due)]).sort((a, b) => b[2] - a[2]);
      return { cols: [['Buyer', 'text'], ['Bills', 'num'], ['Sold', 'money'], ['Received', 'money'], ['Still due', 'money']], rows: by, foot: ['Total', sum(by, (r) => r[1]), sum(by, (r) => r[2]), sum(by, (r) => r[3]), sum(by, (r) => r[4])] }; } },
  { id: 'expenses', title: 'Expenses', icon: 'receipt', desc: 'Running costs by type', period: true,
    build: (c) => { const l = txns('expense', c.r); const by = [...groupBy(l, (t) => t.category || 'Other')].map(([k, x]) => [k, x.length, sum(x, (t) => t.amount)]).sort((a, b) => b[2] - a[2]);
      return { cols: [['Type', 'text'], ['Entries', 'num'], ['Amount', 'money']], rows: by, foot: ['Total', sum(by, (r) => r[1]), sum(by, (r) => r[2])], summary: [['Expenses', money(sum(l, (t) => t.amount))]] }; } },
  { id: 'balances', title: 'Who owes whom', icon: 'arrow-left-right', desc: 'Money to get and to pay, with how old it is',
    build: () => { const rows = S.all('parties').map((p) => [p.name, p.type || '', Calc.partyBalance(p.id)]).filter((r) => Math.abs(r[2]) > 0.5).sort((a, b) => b[2] - a[2]);
      const ag = Calc.aging('get'); const get = sum(rows.filter((r) => r[2] > 0), (r) => r[2]); const pay = -sum(rows.filter((r) => r[2] < 0), (r) => r[2]);
      return { cols: [['Party', 'text'], ['Type', 'text'], ['Balance (+ to get, − to pay)', 'money']], rows, summary: [['To get', money(get)], ['To pay', money(pay)], ['Owed over 30 days', money(ag.d30p)]] }; } },
  { id: 'daily', title: 'Daily log of a flock', icon: 'journal-text', desc: 'Deaths, feed, weight and water day by day', flock: true,
    build: (c) => { const f = S.get('flocks', c.flockId); if (!f) return { cols: [['Choose a flock', 'text']], rows: [] };
      const l = Calc.logsOf(f.id).slice().sort((a, b) => a.date.localeCompare(b.date));
      return { cols: [['Date', 'date'], ['Day', 'num'], ['Died', 'num'], ['Culled', 'num'], ['Feed (bags)', 'dec'], ['Weight (g)', 'num'], ['Water (L)', 'num'], ['Note', 'text']],
        rows: l.map((x) => [x.date, daysBetween(f.placedDate, x.date) + 1, Calc.logDeaths(x), x.culls || 0, Calc.logFeed(x), x.weight || '', x.water || '', x.note || '']),
        foot: ['Total', '', sum(l, Calc.logDeaths), sum(l, (x) => x.culls), sum(l, Calc.logFeed), '', sum(l, (x) => x.water), ''] }; } },
  { id: 'eggs', title: 'Egg production', icon: 'egg', desc: 'Eggs per day by grade, and how many hens are laying', flock: 'layer',
    build: (c) => { const f = S.get('flocks', c.flockId); if (!f) return { cols: [['Choose a layer flock', 'text']], rows: [] };
      const l = Calc.logsOf(f.id).filter((x) => Calc.logEggs(x) > 0).sort((a, b) => a.date.localeCompare(b.date));
      return { cols: [['Date', 'date'], ...EGG_FIELDS.map((e) => [e.label, 'num']), ['Total', 'num'], ['Birds', 'num'], ['Laying %', 'dec']],
        rows: l.map((x) => { const alive = Calc.flockStats(f.id, x.date).alive; const tot = Calc.logEggs(x); return [x.date, ...EGG_FIELDS.map((e) => x.eggs?.[e.id] || 0), tot, alive, alive ? (tot / alive) * 100 : '']; }),
        foot: ['Total', ...EGG_FIELDS.map((e) => sum(l, (x) => x.eggs?.[e.id])), sum(l, Calc.logEggs), '', ''] }; } },
  { id: 'cashflow', title: 'Money in and out by month', icon: 'bar-chart', desc: 'Cash actually received and paid, last 12 months',
    build: () => { const f = Calc.cashFlowByMonth(12); return { cols: [['Month', 'text'], ['Money in', 'money'], ['Money out', 'money'], ['Net', 'money']], rows: f.map((r) => [mlabel(r.key), r.in, r.out, r.in - r.out]), foot: ['Total', sum(f, (r) => r.in), sum(f, (r) => r.out), sum(f, (r) => r.in - r.out)] }; } },
  { id: 'feed', title: 'Feed bought and used', icon: 'basket2', desc: 'Feed by month: bags bought, bags used, average price',
    build: () => { const keys = new Set(); const buy = new Map(); const spent = new Map(); const used = new Map();
      for (const t of S.scoped('txns').filter((x) => x.kind === 'purchase' && x.purchaseType === 'feed')) { const k = t.date.slice(0, 7); keys.add(k); buy.set(k, (buy.get(k) || 0) + (t.details?.bags || 0)); spent.set(k, (spent.get(k) || 0) + t.amount); }
      const ids = new Set(S.scoped('flocks').map((f) => f.id));
      for (const l of S.all('logs').filter((x) => ids.has(x.flockId))) { const k = l.date.slice(0, 7); keys.add(k); used.set(k, (used.get(k) || 0) + Calc.logFeed(l)); }
      const rows = [...keys].sort().map((k) => [mlabel(k), buy.get(k) || 0, used.get(k) || 0, spent.get(k) || 0, buy.get(k) ? spent.get(k) / buy.get(k) : '']);
      return { cols: [['Month', 'text'], ['Bought (bags)', 'dec'], ['Used (bags)', 'dec'], ['Spent', 'money'], ['Avg price/bag', 'num']], rows, foot: ['Total', sum(rows, (r) => r[1]), sum(rows, (r) => r[2]), sum(rows, (r) => r[3]), ''] }; } },
];

function fmtCell(v, kind) {
  if (v === '' || v == null) return '';
  if (kind === 'text') return esc(v);
  if (kind === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(v) ? esc(fmtDate(v)) : esc(v);
  if (typeof v !== 'number') return esc(v);
  if (kind === 'dec') return fmtDec(v, 1);
  if (kind === 'dec2') return fmtDec(v, 2);
  return fmtNum(v);
}
const isNum = (k) => k !== 'text' && k !== 'date';

function tableHTML(rep, out) {
  const bold = new Set(out.bold || []);
  return `<div class="table-responsive"><table class="table table-sm table-report align-middle mb-0"><thead><tr>${out.cols.map(([h, k]) => `<th class="${isNum(k) ? 'num' : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>
    ${out.rows.length ? out.rows.map((r) => `<tr class="${bold.has(r[0]) ? 'fw-bold' : ''}">${r.map((v, i) => `<td class="${isNum(out.cols[i][1]) ? 'num' : ''}">${fmtCell(v, out.cols[i][1])}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${out.cols.length}" class="text-center text-muted-2 py-4">Nothing to show for this choice</td></tr>`}</tbody>
    ${out.foot ? `<tfoot><tr>${out.foot.map((v, i) => `<td class="${isNum(out.cols[i][1]) ? 'num' : ''}">${fmtCell(v, out.cols[i][1])}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;
}

const mem = { period: 'month', flockId: '' };

export default {
  live: false,
  async render(el, { params, setTitle }) {
    const $el = $(el); const id = params[0]; const rep = REPORTS.find((r) => r.id === id);
    if (!rep) {
      $el.html(`${UI.pageHeader('Reports')}<div class="row g-3">${REPORTS.map((r) => `<div class="col-12 col-md-6"><a href="#/reports/${r.id}" class="list-card d-block text-decoration-none" style="color:inherit"><div class="list-row"><span class="ico y"><i class="bi bi-${r.icon}"></i></span>
        <div class="main"><div class="title">${esc(r.title)}</div><div class="sub">${esc(r.desc)}</div></div><i class="bi bi-chevron-right text-muted-2"></i></div></a></div>`).join('')}</div>`);
      return;
    }
    setTitle(rep.title);
    const draw = () => {
      const flocks = rep.flock ? flockPick(rep.flock === 'layer') : [];
      if (rep.flock && !flocks.some((f) => f.id === mem.flockId)) mem.flockId = (flocks.find((f) => f.status !== 'closed') || flocks[0])?.id || '';
      const r = range(mem.period); const out = rep.build({ r, flockId: mem.flockId });
      const label = rep.period ? PERIODS.find(([k]) => k === mem.period)[1] : rep.flock ? Calc.flockName(S.get('flocks', mem.flockId)) : '';
      $el.html(`${UI.pageHeader(rep.title, '', '#/reports', label)}
        ${rep.period ? `<div class="chips mb-3">${PERIODS.map(([k, l]) => `<button type="button" class="chip ${k === mem.period ? 'active' : ''}" data-p="${k}">${l}</button>`).join('')}</div>` : ''}
        ${rep.flock ? (flocks.length ? `<select class="form-select mb-3 f-sel">${flocks.map((f) => `<option value="${esc(f.id)}" ${f.id === mem.flockId ? 'selected' : ''}>${esc(Calc.flockName(f))} · ${esc(fmtDate(f.placedDate))}</option>`).join('')}</select>` : UI.emptyState('No flocks yet', 'egg')) : ''}
        ${out.summary ? `<div class="tiles">${out.summary.map(([k, v]) => `<div class="tile"><div class="stat-l">${esc(k)}</div><div class="stat-v money" style="font-size:1.2rem">${v}</div></div>`).join('')}</div>` : ''}
        <div class="p-card" style="padding:6px">${tableHTML(rep, out)}</div>
        <div class="d-flex gap-2 mb-4"><button class="btn btn-primary flex-grow-1 btn-pdf"><i class="bi bi-file-earmark-pdf"></i>Save as PDF</button><button class="btn btn-light btn-csv"><i class="bi bi-file-earmark-spreadsheet"></i>Excel (CSV)</button></div>`);
      $el.data('out', out); $el.data('label', label);
    };
    draw();
    $el.on('click', '[data-p]', function () { mem.period = this.dataset.p; draw(); });
    $el.on('change', '.f-sel', function () { mem.flockId = this.value; draw(); });
    $el.on('click', '.btn-csv', () => { const o = $el.data('out'); downloadFile(`${rep.id}-${today()}.csv`, toCSV([o.cols.map((c) => c[0]), ...o.rows, ...(o.foot ? [o.foot] : [])]), 'text/csv'); });
    $el.on('click', '.btn-pdf', () => { const o = $el.data('out'); printHTML(`${o.summary ? `<div class="pr-kv">${o.summary.map(([k, v]) => `<div>${esc(k)}<b>${v}</b></div>`).join('')}</div>` : ''}${tableHTML(rep, o)}`, { title: `${rep.title}${$el.data('label') ? ' — ' + $el.data('label') : ''}`, landscape: o.cols.length > 7 }); });
  },
};
