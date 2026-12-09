// Data tools for the "Ask Munshi" copilot. The model never calculates: it calls one of these, we answer from the
// same figures the screens show (calc.js), and it writes the report from the result.
// Every result is plain JSON with units in the field names. Money tools are only offered to roles that may see money.
import * as S from './store.js';
import * as C from './calc.js';
import * as Auth from './auth.js';
import { getSettings } from '../core/settings.js';
import { today, daysBetween, sum, round1, round2, lc, monthKey } from '../core/utils.js';
import { MORTALITY } from '../core/consts.js';

const r0 = (n) => Math.round(Number(n) || 0);
const r1 = (n) => (n == null || !Number.isFinite(n) ? null : round1(n));
const r2 = (n) => (n == null || !Number.isFinite(n) ? null : round2(n));
const cap = (list, n = 25) => list.slice(0, n);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

// ---------- flock lookup ----------
function flockText(f) { return lc(`${C.flockName(f)} ${f.name || ''} ${C.houseOf(f)?.name || ''} ${f.placedDate}`); }
function resolveFlocks(q, { onlyRunning = false } = {}) {
  const all = S.scoped('flocks');
  if (!q || /^(all|every|sab|running|active|current)$/i.test(String(q).trim())) return (onlyRunning ? all.filter((f) => f.status !== 'closed') : all);
  const s = lc(q);
  const byId = all.find((f) => f.id === q); if (byId) return [byId];
  const exact = all.filter((f) => lc(C.flockName(f)) === s || lc(f.name) === s); if (exact.length) return exact;
  const words = s.split(/[\s·,\-_/]+/).filter(Boolean);
  return all.filter((f) => words.every((w) => flockText(f).includes(w)));
}
function oneFlock(q) {
  const list = resolveFlocks(q);
  if (!q) return { error: 'Give a flock name. Use list_flocks to see them.' };
  if (!list.length) return { error: `No flock matches "${q}". Use list_flocks to see the names.` };
  if (list.length > 1) { const running = list.filter((f) => f.status !== 'closed'); if (running.length === 1) return { flock: running[0] }; return { error: `More than one flock matches "${q}": ${list.map((f) => `${C.flockLabel(f)} (${f.status})`).join('; ')}. Ask which one, or use the exact name.` }; }
  return { flock: list[0] };
}

function flockCard(f) {
  const fin = C.flockFinance(f.id); const st = fin.stats; const layer = C.isLayer(f); const closed = f.status === 'closed';
  const money = Auth.seesMoney();
  const card = {
    id: f.id, name: C.flockName(f), type: f.type || 'broiler', status: closed ? 'closed' : 'running', placed_date: f.placedDate, closed_date: f.closedDate || null,
    day_of_cycle: st.day, planned_cycle_days: st.cycleDays, birds_placed: st.placed, birds_alive: st.alive, birds_sold: st.soldBirds,
    deaths_total: st.deaths, culls: st.culls, mortality_pct: r1(st.mortality), livability_pct: r1(st.livability),
    feed_used_bags: r1(st.feedBags), feed_used_kg: r0(st.feedKg), fcr: r2(st.fcr), epef: st.epef ? r0(st.epef) : null,
    last_avg_weight_g: st.lastWeight || null, goal_weight_g_for_that_day: r0(st.goalWeight), weight_vs_goal_g: st.lastWeight ? r0(st.lastWeight - st.goalWeight) : null,
    sold_kg: r0(st.soldKg), todays_log_filled: st.logged, days_missing_in_log: C.missedDays(f.id).filter((d) => d < today()).length,
  };
  if (layer) Object.assign(card, { eggs_total: st.eggs, eggs_last_log: st.eggsLast, hdp_pct_last_log: r1(st.hdp) });
  if (money) Object.assign(card, { profit_is_final: closed, revenue_rs: r0(fin.revenue), total_cost_rs: r0(fin.totalCost), profit_rs: r0(fin.profit), profit_per_bird_rs: r1(fin.profitPerBird), cost_per_kg_rs: st.soldKg ? r1(fin.costPerKg) : null });
  return card;
}

// ---------- tool table ----------
const NEEDS_MONEY = 'money.view';
const flockArg = { type: 'string', description: 'Flock name as shown in the app (partial is fine, e.g. "Shed 2" or "Batch 15"), or its id.' };
const dateArg = (d) => ({ type: 'string', description: `${d} Format YYYY-MM-DD.` });

export const TOOLS = [
  {
    name: 'farm_overview', perm: null, label: 'Farm overview',
    description: 'Start here for broad questions ("how is the farm doing?", "kya haal hai?"). Returns running flocks in brief, cash, money to get and to pay, feed days left, and the app\'s own "needs attention" list.',
    parameters: { type: 'object', properties: {}, required: [] },
    run() {
      const running = C.activeFlocks(); const stock = C.stockLevels(); const money = Auth.seesMoney();
      const out = {
        today: today(), farm_scope: S.activeFarmId() === 'all' ? 'all farms' : S.get('farms', S.activeFarmId())?.name,
        running_flocks: running.map((f) => { const c = flockCard(f); return { name: c.name, type: c.type, day: c.day_of_cycle, birds_alive: c.birds_alive, mortality_pct: c.mortality_pct, fcr: c.fcr, epef: c.epef, last_avg_weight_g: c.last_avg_weight_g, todays_log_filled: c.todays_log_filled, ...(money ? { profit_so_far_rs: c.profit_rs } : {}) }; }),
        closed_flocks_count: S.scoped('flocks').filter((f) => f.status === 'closed').length,
        feed: { bags_left: r1(stock.feed.left), days_left: r1(stock.feed.daysLeft), bags_per_day_recent: r1(stock.feed.perDay) },
        needs_attention: C.attention().slice(0, 12).map((a) => ({ level: a.level, text: a.text })),
      };
      if (money) { const rp = C.receivablesPayables(); Object.assign(out, { cash_and_bank_total_rs: r0(C.totalCash()), money_to_get_rs: r0(rp.get), money_to_pay_rs: r0(rp.pay) }); }
      return out;
    },
  },
  {
    name: 'list_flocks', perm: 'flock.view', label: 'Flock list',
    description: 'All flocks (running and closed) with the key figures for each: birds, mortality %, FCR, EPEF, weight vs goal and profit. Use it to compare flocks, find the best or worst, or learn exact flock names. Also returns rankings.',
    parameters: { type: 'object', properties: { status: { type: 'string', enum: ['running', 'closed', 'all'], description: 'Default all.' } }, required: [] },
    run({ status = 'all' } = {}) {
      let list = S.scoped('flocks'); if (status === 'running') list = list.filter((f) => f.status !== 'closed'); if (status === 'closed') list = list.filter((f) => f.status === 'closed');
      const cards = list.map(flockCard); const money = Auth.seesMoney();
      const rank = (key, dir, only = (c) => c[key] != null) => { const xs = cards.filter(only).sort((a, b) => dir * (a[key] - b[key])); return xs.length ? xs.map((c) => `${c.name} (${key}=${c[key]})`) : []; };
      const out = { count: cards.length, flocks: cards, notes: 'Broiler FCR and EPEF are only comparable between broiler flocks of similar age. A running flock has not finished, so compare running flocks at the same day of cycle with care. For a running flock profit_rs is only "so far" (costs already spent, birds not all sold yet) and is NOT a loss or final profit: say so.' };
      out.rankings = { best_epef_first: rank('epef', -1), lowest_fcr_first: rank('fcr', 1), lowest_mortality_first: rank('mortality_pct', 1, () => true) };
      if (money) out.rankings.highest_profit_per_bird_first_closed_flocks_only = rank('profit_per_bird_rs', -1, (c) => c.status === 'closed');
      return out;
    },
  },
  {
    name: 'flock_report', perm: 'flock.view', label: 'Flock report',
    description: 'Full detail for ONE flock: performance, money (revenue, cost by category, profit, cost per kg), vaccines, health cases, the last days of the daily log, weight vs goal, and what it would earn if sold today. Use it to explain how a flock is doing or to write a flock report.',
    parameters: { type: 'object', properties: { flock: flockArg }, required: ['flock'] },
    run({ flock }) {
      const r = oneFlock(flock); if (r.error) return r; const f = r.flock; const card = flockCard(f); const fin = C.flockFinance(f.id); const money = Auth.seesMoney();
      const series = C.flockSeries(f.id); const last = series.slice(-7);
      const out = { summary: card,
        last_7_log_days: last.map((x) => ({ date: x.date, day: x.day, deaths: x.deaths, feed_bags: r1(x.feed), avg_weight_g: x.weight, goal_weight_g: r0(x.goal), eggs: x.eggs })),
        vaccines: S.all('vaccines').filter((v) => v.flockId === f.id).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((v) => ({ name: v.name, due: v.dueDate, state: C.vaccineState(v), done_date: v.doneDate || null })),
        health_cases: S.all('cases').filter((c) => c.flockId === f.id).map((c) => ({ date: c.date, disease: c.disease, symptoms: c.symptoms, birds_affected: c.affected, treatment: c.treatment, status: c.status })),
        alerts: { daily_mortality_warn_pct: MORTALITY.dailyWarn, flock_mortality_warn_pct: MORTALITY.flockWarn, flock_mortality_bad_pct: MORTALITY.flockBad } };
      if (money) {
        out.money = { revenue_rs: r0(fin.revenue), revenue_by_type: fin.revenueRows.map((x) => ({ name: x.name, rs: r0(x.value) })), cost_by_category: fin.costRows.map((x) => ({ name: x.name, rs: r0(x.value) })), shared_farm_costs_share_rs: r0(fin.shared), total_cost_rs: r0(fin.totalCost), profit_rs: r0(fin.profit),
          cost_per_bird_rs: r1(fin.costPerBird), cost_per_kg_rs: card.sold_kg ? r1(fin.costPerKg) : null, profit_per_bird_rs: r1(fin.profitPerBird), profit_per_kg_rs: card.sold_kg ? r1(fin.profitPerKg) : null };
        const sold = C.ifSoldToday(f.id); if (sold) out.if_sold_today = { rate_rs_per_kg: sold.rate, rate_date: sold.rateDate, standing_kg: r0(sold.kg), value_rs: r0(sold.value), flock_profit_rs: r0(sold.profit) };
      }
      return out;
    },
  },
  {
    name: 'daily_log', perm: 'flock.view', label: 'Daily log',
    description: 'Day-by-day log of ONE flock (deaths, feed bags, weight vs goal, eggs). Use for trends such as "deaths this week" or "is weight on track?".',
    parameters: { type: 'object', properties: { flock: flockArg, days: { type: 'integer', description: 'How many latest log days, default 14, max 60.' } }, required: ['flock'] },
    run({ flock, days = 14 }) {
      const r = oneFlock(flock); if (r.error) return r; const n = Math.min(60, Math.max(1, Number(days) || 14));
      const series = C.flockSeries(r.flock.id).slice(-n);
      return { flock: C.flockName(r.flock), rows: series.map((x) => ({ date: x.date, day: x.day, deaths: x.deaths, feed_bags: r1(x.feed), avg_weight_g: x.weight, goal_weight_g: r0(x.goal), eggs: x.eggs, water_l: x.water || null })),
        totals: { deaths: sum(series, (x) => x.deaths), feed_bags: r1(sum(series, (x) => x.feed)), eggs: sum(series, (x) => x.eggs || 0) } };
    },
  },
  {
    name: 'money_summary', perm: NEEDS_MONEY, label: 'Money summary',
    description: 'Sales, purchases, expenses and profit between two dates, with spending by category. Use for "this month\'s profit", "kharcha", "bikri". Pick the dates from today\'s date.',
    parameters: { type: 'object', properties: { from: dateArg('Start date, inclusive.'), to: dateArg('End date, inclusive.') }, required: ['from', 'to'] },
    run({ from, to }) {
      if (!isDate(from) || !isDate(to)) return { error: 'from and to must be YYYY-MM-DD.' };
      const s = C.periodSummary(from, to);
      return { from, to, sales_rs: r0(s.sales), purchases_rs: r0(s.purchases), expenses_rs: r0(s.expenses), total_spend_rs: r0(s.spend), profit_rs: r0(s.profit), entries: s.count, spend_by_category: s.cats.map((c) => ({ name: c.name, rs: r0(c.value) })),
        note: 'Profit here is billed sales minus billed purchases and expenses in the period, not cash received. Chicks and feed bought for a flock that is not sold yet lower it.' };
    },
  },
  {
    name: 'cash_flow_by_month', perm: NEEDS_MONEY, label: 'Monthly cash flow',
    description: 'Cash in and cash out per month for the last months.',
    parameters: { type: 'object', properties: { months: { type: 'integer', description: 'Default 6, max 12.' } }, required: [] },
    run({ months = 6 } = {}) { return { months: C.cashFlowByMonth(Math.min(12, Math.max(1, Number(months) || 6))).map((m) => ({ month: m.key, cash_in_rs: r0(m.in), cash_out_rs: r0(m.out), net_rs: r0(m.in - m.out) })) }; },
  },
  {
    name: 'accounts_and_parties', perm: NEEDS_MONEY, label: 'Balances',
    description: 'Cash and bank balances, who owes the farm money (customers) and whom the farm owes (suppliers), largest first, with how old the oldest unpaid bill is. Use for "udhaar", "wasooli", "baqaya", "kitna dena hai".',
    parameters: { type: 'object', properties: {}, required: [] },
    run() {
      const rp = C.receivablesPayables(); const get = C.aging('get'); const pay = C.aging('pay');
      return { cash_and_bank_total_rs: r0(C.totalCash()), accounts: S.all('accounts').filter((a) => a.active !== false).map((a) => ({ name: a.name, type: a.type, balance_rs: r0(C.accountBalance(a.id)) })),
        money_to_get_rs: r0(rp.get), money_to_pay_rs: r0(rp.pay),
        owed_to_us: { by_age_rs: { up_to_7_days: r0(get.d7), '8_to_30_days': r0(get.d30), over_30_days: r0(get.d30p) }, parties: cap(get.rows, 15).map((x) => ({ name: x.party.name, rs: r0(x.amount), oldest_bill_days: x.age })) },
        we_owe: { by_age_rs: { up_to_7_days: r0(pay.d7), '8_to_30_days': r0(pay.d30), over_30_days: r0(pay.d30p) }, parties: cap(pay.rows, 15).map((x) => ({ name: x.party.name, rs: r0(x.amount), oldest_bill_days: x.age })) } };
    },
  },
  {
    name: 'search_transactions', perm: NEEDS_MONEY, label: 'Money entries',
    description: 'Find money entries (sales, purchases, expenses, cash received/paid). Filter by kind, dates, flock, party name or category. Returns the latest matches (max 30) and the total of the matches. Use for "last feed purchase", "Ali ko kitna becha", "bijli ka kharcha".',
    parameters: { type: 'object', properties: { kind: { type: 'string', enum: ['sale', 'purchase', 'expense', 'receive', 'pay', 'settle', 'transfer', 'capital'] }, from: dateArg('Start date.'), to: dateArg('End date.'), flock: flockArg, party: { type: 'string', description: 'Part of the party name.' }, category: { type: 'string', description: 'Part of the category, e.g. Feed, Medicine, Salary.' }, limit: { type: 'integer', description: 'Default 15, max 30.' } }, required: [] },
    run({ kind, from, to, flock, party, category, limit = 15 } = {}) {
      let fid = null; if (flock) { const r = oneFlock(flock); if (r.error) return r; fid = r.flock.id; }
      let list = C.scopedTxns();
      if (kind) list = list.filter((t) => t.kind === kind); if (isDate(from)) list = list.filter((t) => t.date >= from); if (isDate(to)) list = list.filter((t) => t.date <= to);
      if (fid) list = list.filter((t) => t.flockId === fid);
      if (party) list = list.filter((t) => lc(S.get('parties', t.partyId)?.name).includes(lc(party)));
      if (category) list = list.filter((t) => lc(t.category).includes(lc(category)) || lc(t.purchaseType).includes(lc(category)));
      list = [...list].sort((a, b) => b.date.localeCompare(a.date));
      const n = Math.min(30, Math.max(1, Number(limit) || 15));
      return { matches: list.length, total_amount_rs: r0(sum(list, (t) => t.amount)), total_paid_rs: r0(sum(list, (t) => t.paid)),
        latest: list.slice(0, n).map((t) => ({ date: t.date, kind: t.kind, category: t.category || null, party: S.get('parties', t.partyId)?.name || null, flock: t.flockId ? C.flockName(S.get('flocks', t.flockId)) : null, qty: t.qty || null, unit: t.unit || null, rate: t.rate || null, amount_rs: r0(t.amount), paid_rs: t.paid != null ? r0(t.paid) : null, note: t.note || null })) };
    },
  },
  {
    name: 'party_ledger', perm: ['money.view', 'party.view'], label: 'Party ledger',
    description: 'One buyer or supplier: current balance (positive = they owe the farm, negative = the farm owes them) and their recent entries. Use for "Ali ka hisaab".',
    parameters: { type: 'object', properties: { party: { type: 'string', description: 'Part of the party name.' } }, required: ['party'] },
    run({ party }) {
      const found = S.all('parties').filter((p) => lc(p.name).includes(lc(party)));
      if (!found.length) return { error: `No party matches "${party}".`, parties_known: cap(S.all('parties').map((p) => p.name), 30) };
      return { matches: cap(found, 5).map((p) => { const bal = C.partyBalance(p.id); return { name: p.name, type: p.type, phone: p.phone || null, balance_rs: r0(bal), meaning: bal > 0.5 ? 'they owe the farm' : bal < -0.5 ? 'the farm owes them' : 'settled',
        recent: C.eventsOfParty(p.id).slice(-10).reverse().map((e) => ({ date: e.date, change_rs: r0(e.delta), what: e.opening ? 'opening balance' : `${e.txn?.kind}${e.txn?.category ? ' – ' + e.txn.category : ''}`, total_rs: e.txn ? r0(e.txn.amount) : null })) }; }) };
    },
  },
  {
    name: 'stock_status', perm: 'stock.view', label: 'Feed and stock',
    description: 'Feed bags and fuel left, how many days the feed will last, medicines left, and the latest feed price per bag.',
    parameters: { type: 'object', properties: {}, required: [] },
    run() {
      const s = C.stockLevels(); const money = Auth.seesMoney();
      return { feed: { bought_bags: r1(s.feed.in), used_bags: r1(s.feed.used), left_bags: r1(s.feed.left), recent_use_bags_per_day: r1(s.feed.perDay), days_left: r1(s.feed.daysLeft), bag_kg: C.feedBagKg(), ...(money ? { last_price_per_bag_rs: r0(C.lastFeedRatePerBag()) } : {}) },
        fuel: { bought_litres: r1(s.fuel.in), used_litres: r1(s.fuel.used), left_litres: r1(s.fuel.left) },
        medicines: s.meds.map((m) => ({ name: m.name, unit: m.unit, bought: r1(m.bought), used: r1(m.used), left: r1(m.left) })),
        note: 'Stock is worked out as purchases minus what the daily logs record as used; it is not a physical count.' };
    },
  },
  {
    name: 'vaccines', perm: 'flock.view', label: 'Vaccines',
    description: 'Vaccines not yet done on running flocks, with due dates and whether late, due today, soon or later.',
    parameters: { type: 'object', properties: { flock: flockArg }, required: [] },
    run({ flock } = {}) {
      let list = C.pendingVaccines();
      if (flock) { const r = oneFlock(flock); if (r.error) return r; list = list.filter((v) => v.flockId === r.flock.id); }
      return { today: today(), pending: cap(list, 40).map((v) => ({ flock: C.flockName(S.get('flocks', v.flockId)), vaccine: v.name, route: v.route || null, due: v.dueDate, state: C.vaccineState(v), days_from_today: daysBetween(today(), v.dueDate) })) };
    },
  },
  {
    name: 'market_rates', perm: null, label: 'Market rates',
    description: 'Latest broiler (live per kg), egg and chick rates the owner typed for a city, with change from the previous entry and the recent history. These are the owner\'s own entries, not live market data.',
    parameters: { type: 'object', properties: { city: { type: 'string', description: 'Default: the farm\'s city.' } }, required: [] },
    run({ city } = {}) {
      const c = city || getSettings().city; const rows = S.all('rates').filter((r) => lc(r.city) === lc(c)).sort((a, b) => b.date.localeCompare(a.date));
      if (!rows.length) return { city: c, error: 'No rates have been entered for this city.' };
      return { city: c, latest_date: rows[0].date, latest: rows[0].values, previous: rows[1] ? { date: rows[1].date, values: rows[1].values } : null, history: rows.slice(0, 10).map((r) => ({ date: r.date, ...r.values })) };
    },
  },
  {
    name: 'team_and_salary', perm: ['team.view', 'money.view'], label: 'Team',
    description: 'Employees with salary, this month\'s attendance and earned pay, and what is still payable.',
    parameters: { type: 'object', properties: {}, required: [] },
    run() {
      const key = monthKey(today());
      return { month: key, employees: S.all('employees').filter((e) => e.status !== 'left').map((e) => { const l = C.employeeLedger(e.id); const a = C.monthAttendance(e.id, key).counts; return { name: e.name, job: e.job, monthly_salary_rs: r0(e.salary), this_month: { present: a.present, absent: a.absent, leave: a.leave, half_days: a.half }, earned_this_month_rs: r0(C.monthEarned(e.id, key)), total_payable_now_rs: r0(l.payable) }; }) };
    },
  },
  {
    name: 'partners', perm: 'partner.view', label: 'Partners',
    description: 'Investors: capital put in and taken out, profit share from closed flocks, and the balance.',
    parameters: { type: 'object', properties: {}, required: [] },
    run() { return { partners: S.all('partners').map((p) => { const l = C.partnerLedger(p.id); return { name: p.name, share_pct: p.sharePct, put_in_rs: r0(l.put), taken_out_rs: r0(l.took), profit_share_rs: r0(l.profitShare), balance_rs: r0(l.balance) }; }) }; },
  },
];

export function toolsFor() { return TOOLS.filter((t) => !t.perm || (Array.isArray(t.perm) ? t.perm.some(Auth.can) : Auth.can(t.perm))); }
export const toolSpecs = () => toolsFor().map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
export const toolLabel = (name) => TOOLS.find((t) => t.name === name)?.label || name;

export function runTool(name, args) {
  const t = toolsFor().find((x) => x.name === name);
  if (!t) return { error: `Tool ${name} is not available for this user.` };
  try { return t.run(args || {}) ?? { error: 'No data.' }; } catch (e) { console.error('copilot tool', name, e); return { error: `Could not read this data (${e.message}).` }; }
}

// A short, factual picture of the farm for the system prompt (no figures that a tool should supply).
export function farmFacts() {
  const st = getSettings();
  return { today: today(), farm: st.business?.name, city: st.city, currency: st.currency || 'Rs', feed_bag_kg: C.feedBagKg(), fcr_mode: st.fcrMode === 'sold' ? 'sold weight only' : 'sold weight + birds still in shed', default_goal_weight_g: st.goalWeight, default_cycle_days: st.cycleDays, alert_levels_pct: MORTALITY, user_role: Auth.user()?.role,
    not_allowed_for_this_user: [!Auth.seesMoney() && 'money: sales, purchases, expenses, profit, cash, balances, who owes whom', !Auth.can('stock.view') && 'feed and medicine stock', !Auth.can('team.view') && 'team and salaries', !Auth.can('partner.view') && 'partners', !Auth.can('flock.view') && 'flocks'].filter(Boolean) };
}
