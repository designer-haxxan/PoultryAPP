// Derived figures, all computed from the in-memory store: balances, flock performance, costs, stock, alerts.
// Nothing here is stored. Totals are therefore always consistent with the records.
import * as S from './store.js';
import { getSettings } from '../core/settings.js';
import { today, addDays, daysBetween, sum, groupBy, round1, monthKey, daysInMonth, lc } from '../core/utils.js';
import { goalAt, MORTALITY } from '../core/consts.js';

// ---------- memoisation (cleared whenever data changes) ----------
let memoVer = -1; const memoCache = new Map();
export function memo(key, fn) {
  if (memoVer !== S.version()) { memoCache.clear(); memoVer = S.version(); }
  if (!memoCache.has(key)) memoCache.set(key, fn());
  return memoCache.get(key);
}

const logIndex = () => memo('logIdx', () => {
  const m = groupBy(S.all('logs'), 'flockId');
  for (const l of m.values()) l.sort((a, b) => a.date.localeCompare(b.date));
  return m;
});
const txnIndex = () => memo('txnIdx', () => groupBy(S.all('txns').filter((t) => t.flockId), 'flockId'));
export const logsOf = (flockId) => logIndex().get(flockId) || [];
export const txnsOf = (flockId) => txnIndex().get(flockId) || [];

export const feedBagKg = () => Number(getSettings().feedBagKg) || 50;
export const logDeaths = (l) => (l.deathsAM || 0) + (l.deathsPM || 0);
export const logFeed = (l) => (l.feedDay || 0) + (l.feedNight || 0);
export const logEggs = (l) => sum(Object.values(l.eggs || {}));
export const logGoodEggs = (l) => (l.eggs?.large || 0) + (l.eggs?.medium || 0) + (l.eggs?.small || 0);

// ---------- money movement: the single source of truth for who owes whom ----------
// Party balance: positive = the party owes you ("to get"), negative = you owe the party ("to pay").
// Account balance: cash or bank money actually held.
function effects(t) {
  const fx = [];
  const P = (id, d) => { if (id && d) fx.push({ party: id, delta: d }); };
  const A = (id, d) => { if (id && d) fx.push({ account: id, delta: d }); };
  const amt = t.amount || 0; const paid = t.paid || 0;
  switch (t.kind) {
    case 'sale': P(t.partyId, amt - paid); A(t.accountId, paid); break;
    case 'purchase': case 'expense': P(t.partyId, -(amt - paid)); A(t.accountId, -paid); break;
    case 'receive': P(t.partyId, -amt); A(t.accountId, amt); break;
    case 'pay': P(t.partyId, amt); A(t.accountId, -amt); break;
    case 'settle': P(t.fromPartyId, -amt); P(t.toPartyId, amt); break;
    case 'transfer': A(t.fromAccountId, -amt); A(t.toAccountId, amt); break;
    case 'capital': A(t.accountId, t.dir === 'out' ? -amt : amt); break;
    default: break;
  }
  return fx;
}
export const txnEffects = effects;

const partyEvents = () => memo('partyEvents', () => {
  const m = new Map();
  const push = (id, e) => { if (!m.has(id)) m.set(id, []); m.get(id).push(e); };
  for (const p of S.all('parties')) if (p.openingBalance) push(p.id, { date: p.openingDate || '2000-01-01', delta: p.openingBalance, opening: true });
  for (const t of S.all('txns')) for (const f of effects(t)) if (f.party) push(f.party, { date: t.date, delta: f.delta, txn: t });
  for (const l of m.values()) l.sort((a, b) => a.date.localeCompare(b.date) || (a.txn?.createdAt || '').localeCompare(b.txn?.createdAt || ''));
  return m;
});
export const eventsOfParty = (id) => partyEvents().get(id) || [];

export const partyBalances = () => memo('partyBal', () => {
  const m = new Map();
  for (const [id, ev] of partyEvents()) m.set(id, sum(ev, (e) => e.delta));
  return m;
});
export const partyBalance = (id) => partyBalances().get(id) || 0;

const accountEvents = () => memo('acctEvents', () => {
  const m = new Map();
  const push = (id, e) => { if (!m.has(id)) m.set(id, []); m.get(id).push(e); };
  for (const a of S.all('accounts')) if (a.openingBalance) push(a.id, { date: a.openingDate || '2000-01-01', delta: a.openingBalance, opening: true });
  for (const t of S.all('txns')) for (const f of effects(t)) if (f.account) push(f.account, { date: t.date, delta: f.delta, txn: t });
  for (const l of m.values()) l.sort((a, b) => a.date.localeCompare(b.date) || (a.txn?.createdAt || '').localeCompare(b.txn?.createdAt || ''));
  return m;
});
export const eventsOfAccount = (id) => accountEvents().get(id) || [];
export const accountBalance = (id) => sum(eventsOfAccount(id), (e) => e.delta);
export const totalCash = () => sum(S.all('accounts').filter((a) => a.active !== false && a.type !== 'munshi'), (a) => accountBalance(a.id));

// Totals of money to get / to pay.
export function receivablesPayables() {
  return memo('recpay', () => {
    let get = 0; let pay = 0;
    for (const p of S.all('parties')) { const b = partyBalance(p.id); if (b > 0.5) get += b; else if (b < -0.5) pay -= b; }
    return { get, pay };
  });
}

// How old is the money you are owed / owe? Payments clear the oldest bills first, so what remains open is the newest.
export function aging(direction) {
  return memo('aging:' + direction, () => {
    const buckets = { d7: 0, d30: 0, d30p: 0, total: 0 };
    const rows = [];
    const t0 = today();
    for (const p of S.all('parties')) {
      const bal = partyBalance(p.id);
      const owed = direction === 'get' ? bal : -bal;
      if (owed <= 0.5) continue;
      let remaining = owed; let oldest = 0;
      const ev = [...eventsOfParty(p.id)].reverse();
      for (const e of ev) {
        const inc = direction === 'get' ? e.delta : -e.delta;
        if (inc <= 0) continue;
        const take = Math.min(remaining, inc);
        const age = Math.max(0, daysBetween(e.date, t0));
        if (age <= 7) buckets.d7 += take; else if (age <= 30) buckets.d30 += take; else buckets.d30p += take;
        oldest = Math.max(oldest, age);
        remaining -= take;
        if (remaining <= 0.5) break;
      }
      if (remaining > 0.5) { buckets.d30p += remaining; oldest = Math.max(oldest, 31); } // opening balance with no dated bill
      buckets.total += owed;
      rows.push({ party: p, amount: owed, age: oldest });
    }
    rows.sort((a, b) => b.amount - a.amount);
    return { ...buckets, rows };
  });
}

// ---------- period summaries ----------
export const scopedTxns = () => memo('scopedTxns', () => S.scoped('txns'));

export function cashFlowByMonth(n = 6) {
  const keys = []; let d = today().slice(0, 7) + '-01';
  for (let i = 0; i < n; i++) { keys.unshift(d.slice(0, 7)); d = addDays(d, -1).slice(0, 7) + '-01'; }
  const rows = keys.map((k) => ({ key: k, in: 0, out: 0 }));
  const at = new Map(rows.map((r) => [r.key, r]));
  for (const t of scopedTxns()) {
    const r = at.get(monthKey(t.date)); if (!r) continue;
    const paid = t.paid || 0; const amt = t.amount || 0;
    if (t.kind === 'sale') r.in += paid;
    else if (t.kind === 'receive') r.in += amt;
    else if (t.kind === 'capital') { if (t.dir === 'out') r.out += amt; else r.in += amt; }
    else if (t.kind === 'purchase' || t.kind === 'expense') r.out += paid;
    else if (t.kind === 'pay') r.out += amt;
  }
  return rows;
}

// Sales vs spending between two dates (inclusive), counted when billed.
export function periodSummary(from, to) {
  const list = scopedTxns().filter((t) => t.date >= from && t.date <= to);
  const sales = sum(list.filter((t) => t.kind === 'sale'), (t) => t.amount);
  const purchases = sum(list.filter((t) => t.kind === 'purchase'), (t) => t.amount);
  const expenses = sum(list.filter((t) => t.kind === 'expense'), (t) => t.amount);
  const byCat = new Map();
  for (const t of list) if (t.kind === 'purchase' || t.kind === 'expense') byCat.set(t.category || 'Other', (byCat.get(t.category || 'Other') || 0) + t.amount);
  const cats = [...byCat].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  return { sales, purchases, expenses, spend: purchases + expenses, profit: sales - purchases - expenses, cats, count: list.length };
}

// ---------- flocks ----------
export const isLayer = (f) => f?.type === 'layer';
export const placedOf = (f) => (f.birdsBought || 0) + (f.freeBirds || 0);

export function houseOf(f) { return S.get('houses', f.houseId); }
export function flockName(f) {
  if (!f) return '';
  const h = houseOf(f);
  return f.name || `${h ? h.name : 'Flock'}`;
}
export function flockLabel(f) { return f ? `${flockName(f)} · ${f.placedDate}` : ''; }
export const activeFlocks = () => S.scoped('flocks').filter((f) => f.status !== 'closed').sort((a, b) => a.placedDate.localeCompare(b.placedDate));

export function flockStats(flockId, asOf = today()) {
  return memo(`fs:${flockId}:${asOf}`, () => {
    const f = S.get('flocks', flockId); if (!f) return null;
    const st = getSettings();
    const end = f.closedDate && f.closedDate < asOf ? f.closedDate : asOf;
    const logs = logsOf(flockId).filter((l) => l.date <= end);
    const placed = placedOf(f);
    let deathsAM = 0; let deathsPM = 0; let culls = 0; let feedBags = 0; let water = 0; let diesel = 0; let eggs = 0; let goodEggs = 0; let withWeight = null; let prevWeight = null;
    for (const l of logs) {
      deathsAM += l.deathsAM || 0; deathsPM += l.deathsPM || 0; culls += l.culls || 0;
      feedBags += logFeed(l); water += l.water || 0; diesel += (l.diesel || 0) + (l.brooder || 0);
      eggs += logEggs(l); goodEggs += logGoodEggs(l);
      if (l.weight > 0) { prevWeight = withWeight; withWeight = l; }
    }
    const deaths = deathsAM + deathsPM;
    const sales = txnsOf(flockId).filter((t) => t.kind === 'sale' && t.date <= end);
    const birdSales = sales.filter((t) => t.saleType === 'birds');
    const soldBirds = sum(birdSales, (t) => t.details?.birds);
    const soldKg = sum(birdSales, (t) => t.details?.kg);
    const alive = Math.max(0, placed - deaths - culls - soldBirds);
    const day = Math.max(1, daysBetween(f.placedDate, end) + 1);
    const lastW = withWeight ? withWeight.weight : 0;
    const standingKg = f.status === 'closed' ? 0 : (alive * lastW) / 1000;
    const feedKg = feedBags * feedBagKg();
    const fcrKg = st.fcrMode === 'sold' ? soldKg : soldKg + standingKg;
    const fcr = fcrKg > 0 && feedKg > 0 ? feedKg / fcrKg : null;
    const livability = placed ? ((placed - deaths - culls) / placed) * 100 : 0;
    const avgKg = soldBirds ? soldKg / soldBirds : lastW / 1000;
    const epef = fcr && day ? (livability * avgKg * 100) / (day * fcr) : null;
    const weightDay = withWeight ? daysBetween(f.placedDate, withWeight.date) + 1 : day; // compare a weight with the goal of the day it was taken
    const goalW = goalAt(weightDay, f.goalWeight || st.goalWeight, f.cycleDays || st.cycleDays);
    const todayLog = logs.find((l) => l.date === end) || null;
    const lastLog = logs.length ? logs[logs.length - 1] : null;
    const eggsLast = lastLog ? logEggs(lastLog) : 0;
    const layerAlive = Math.max(1, alive);
    return {
      flock: f, placed, deaths, deathsAM, deathsPM, culls, alive, soldBirds, soldKg, day,
      cycleDays: f.cycleDays || st.cycleDays, mortality: placed ? (deaths / placed) * 100 : 0, livability,
      todayDeaths: todayLog ? logDeaths(todayLog) : 0, todayLog, lastLog, logged: !!todayLog,
      feedBags, feedKg, feedToday: todayLog ? logFeed(todayLog) : 0, water, diesel,
      lastWeight: lastW, prevWeight: prevWeight ? prevWeight.weight : 0, goalWeight: goalW, standingKg, avgKg,
      fcr, epef, eggs, goodEggs, eggsLast, hdp: isLayer(f) && lastLog ? (eggsLast / layerAlive) * 100 : null,
      feedPerBirdG: alive > 0 && todayLog ? (logFeed(todayLog) * feedBagKg() * 1000) / alive : null,
      logCount: logs.length, endDate: end,
    };
  });
}

// Days from placement up to `end` with no log entry (for the missed-days calendar).
export function missedDays(flockId, asOf = today()) {
  const f = S.get('flocks', flockId); if (!f) return [];
  const end = f.closedDate && f.closedDate < asOf ? f.closedDate : asOf;
  const have = new Set(logsOf(flockId).map((l) => l.date));
  const out = [];
  for (let d = f.placedDate; d <= end; d = addDays(d, 1)) if (!have.has(d)) out.push(d);
  return out;
}

// Spread costs that belong to the whole farm (no flock chosen) across the flocks that were running that day,
// in proportion to the birds placed.
function overheadShare(flock) {
  const farmFlocks = S.all('flocks').filter((x) => x.farmId === flock.farmId);
  const out = [];
  for (const t of S.all('txns')) {
    if ((t.kind !== 'expense' && t.kind !== 'purchase') || t.flockId || t.farmId !== flock.farmId) continue;
    const running = farmFlocks.filter((x) => x.placedDate <= t.date && (!x.closedDate || x.closedDate >= t.date));
    if (!running.some((x) => x.id === flock.id)) continue;
    const share = placedOf(flock) / (sum(running, placedOf) || 1);
    out.push({ category: t.category || 'Other', amount: (t.amount || 0) * share, txn: t });
  }
  return out;
}

export function flockFinance(flockId) {
  return memo('ff:' + flockId, () => {
    const f = S.get('flocks', flockId); if (!f) return null;
    const stats = flockStats(flockId, f.closedDate || today());
    const txns = txnsOf(flockId);
    const rev = new Map(); const cost = new Map();
    for (const t of txns) {
      if (t.kind === 'sale') rev.set(t.category || 'Sales', (rev.get(t.category || 'Sales') || 0) + t.amount);
      else if (t.kind === 'purchase' || t.kind === 'expense') cost.set(t.category || 'Other', (cost.get(t.category || 'Other') || 0) + t.amount);
    }
    const shared = overheadShare(f);
    const sharedTotal = sum(shared, (x) => x.amount);
    const toRows = (m) => [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    const revenue = sum([...rev.values()]);
    const bills = sum([...cost.values()]);
    const instock = f.closing?.deduction || 0;
    const totalCost = bills + sharedTotal - instock;
    const profit = revenue - totalCost;
    const placed = placedOf(f);
    return {
      flock: f, stats, revenue, revenueRows: toRows(rev), costRows: toRows(cost), bills, shared: sharedTotal, instock, totalCost, profit,
      costPerBird: placed ? totalCost / placed : 0, costPerKg: stats.soldKg ? totalCost / stats.soldKg : 0,
      revPerBird: placed ? revenue / placed : 0, revPerKg: stats.soldKg ? revenue / stats.soldKg : 0,
      profitPerBird: placed ? profit / placed : 0, profitPerKg: stats.soldKg ? profit / stats.soldKg : 0,
    };
  });
}

// What would this flock earn if the remaining birds were sold today at the latest market rate?
export function ifSoldToday(flockId) {
  const f = S.get('flocks', flockId); const rate = latestRate('broiler');
  if (!f || !rate || f.type === 'layer' || f.status === 'closed') return null;
  const fin = flockFinance(flockId); const st = fin.stats;
  if (!st.standingKg) return null;
  const value = st.standingKg * rate.value;
  return { rate: rate.value, rateDate: rate.date, kg: st.standingKg, value, profit: fin.revenue + value - fin.totalCost, birds: st.alive };
}

export function flockSeries(flockId) {
  const f = S.get('flocks', flockId); if (!f) return [];
  const st = getSettings();
  return logsOf(flockId).map((l) => {
    const day = daysBetween(f.placedDate, l.date) + 1;
    return { date: l.date, day, weight: l.weight || null, goal: goalAt(day, f.goalWeight || st.goalWeight, f.cycleDays || st.cycleDays), deaths: logDeaths(l), feed: logFeed(l), eggs: logEggs(l) || null, water: l.water || 0 };
  });
}

// ---------- stock (per farm scope) ----------
export function stockLevels() {
  return memo('stock:' + S.activeFarmId(), () => {
    const flocks = S.scoped('flocks'); const ids = new Set(flocks.map((f) => f.id));
    const txns = scopedTxns().filter((t) => t.kind === 'purchase');
    const logs = S.all('logs').filter((l) => ids.has(l.flockId));
    const feedIn = sum(txns.filter((t) => t.purchaseType === 'feed'), (t) => t.details?.bags);
    const feedUsed = sum(logs, logFeed);
    const fuelIn = sum(txns.filter((t) => t.purchaseType === 'fuel'), (t) => t.details?.litres);
    const fuelUsed = sum(logs, (l) => (l.diesel || 0) + (l.brooder || 0));
    const meds = new Map();
    const medOf = (name, unit) => { const k = lc(name); if (!meds.has(k)) meds.set(k, { name, unit: unit || '', bought: 0, used: 0, spent: 0 }); return meds.get(k); };
    for (const t of txns.filter((x) => x.purchaseType === 'medicine')) {
      const lines = t.details?.lines || [];
      for (const ln of lines) { if (!ln.name) continue; const m = medOf(ln.name, ln.unit); m.bought += ln.qty || 0; m.spent += (ln.qty || 0) * (ln.rate || 0); }
    }
    for (const l of logs) for (const u of l.meds || []) { if (!u.name) continue; const m = medOf(u.name, u.unit); m.used += u.qty || 0; }
    // Average daily feed use over the last 3 logged days, to estimate how long the feed will last.
    const recent = new Map();
    for (const l of logs) { const d = recent.get(l.date) || 0; recent.set(l.date, d + logFeed(l)); }
    const days = [...recent.keys()].sort().slice(-3);
    const perDay = days.length ? sum(days, (d) => recent.get(d)) / days.length : 0;
    const feedLeft = feedIn - feedUsed;
    return {
      feed: { in: feedIn, used: feedUsed, left: feedLeft, perDay, daysLeft: perDay > 0 ? feedLeft / perDay : null },
      fuel: { in: fuelIn, used: fuelUsed, left: fuelIn - fuelUsed },
      meds: [...meds.values()].map((m) => ({ ...m, left: m.bought - m.used })).sort((a, b) => a.name.localeCompare(b.name)),
      medSpend: sum(txns.filter((t) => t.purchaseType === 'medicine'), (t) => t.amount),
      feedSpend: sum(txns.filter((t) => t.purchaseType === 'feed'), (t) => t.amount),
      feedBought: feedIn,
    };
  });
}

export function lastFeedRatePerBag() {
  const list = S.all('txns').filter((t) => t.kind === 'purchase' && t.purchaseType === 'feed' && t.rate).sort((a, b) => b.date.localeCompare(a.date));
  return list[0]?.rate || 0;
}

// ---------- market rates ----------
export function ratesFor(city, date) { return S.all('rates').find((r) => r.city === city && r.date === date) || null; }
export function latestRate(field, city = getSettings().city) {
  const list = S.all('rates').filter((r) => r.city === city && r.values?.[field] > 0).sort((a, b) => b.date.localeCompare(a.date));
  if (!list.length) return null;
  const prev = list[1];
  return { value: list[0].values[field], date: list[0].date, prev: prev ? prev.values[field] : null, change: prev ? list[0].values[field] - prev.values[field] : null };
}

// ---------- vaccines ----------
export function vaccineDueDate(flock, day) { return addDays(flock.placedDate, day - 1); }
export function vaccineState(v, asOf = today()) {
  if (v.status === 'done') return 'done';
  if (v.dueDate < asOf) return 'late';
  if (v.dueDate === asOf) return 'today';
  return daysBetween(asOf, v.dueDate) <= 3 ? 'soon' : 'later';
}
export function pendingVaccines() {
  const ids = new Set(S.scoped('flocks').filter((f) => f.status !== 'closed').map((f) => f.id));
  return S.all('vaccines').filter((v) => ids.has(v.flockId) && v.status !== 'done').sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

// ---------- "needs attention" ----------
export function attention() {
  return memo('attn:' + S.activeFarmId() + ':' + today(), () => {
    const items = []; const t0 = today();
    for (const f of activeFlocks()) {
      const st = flockStats(f.id);
      const name = flockName(f);
      if (!st.logged) items.push({ level: 'warn', icon: 'bi-journal-plus', text: `${name}: today's log is not filled yet`, href: `#/daily/${f.id}`, key: 'log' });
      const missed = missedDays(f.id).filter((d) => d < t0).length;
      if (missed > 0) items.push({ level: 'warn', icon: 'bi-calendar-x', text: `${name}: ${missed} day(s) missing in the log`, href: `#/daily/${f.id}`, key: 'missed' });
      const dailyPct = st.alive + st.todayDeaths > 0 ? (st.todayDeaths / (st.alive + st.todayDeaths)) * 100 : 0;
      if (dailyPct >= MORTALITY.dailyWarn) items.push({ level: dailyPct >= MORTALITY.dailyBad ? 'bad' : 'warn', icon: 'bi-heartbreak', text: `${name}: ${st.todayDeaths} deaths today (${round1(dailyPct)}%)`, href: `#/flocks/${f.id}`, key: 'deaths' });
      if (st.mortality >= MORTALITY.flockWarn) items.push({ level: st.mortality >= MORTALITY.flockBad ? 'bad' : 'warn', icon: 'bi-graph-down-arrow', text: `${name}: total mortality ${round1(st.mortality)}%`, href: `#/flocks/${f.id}`, key: 'mort' });
      if (f.type !== 'layer' && st.day > st.cycleDays + 2 && st.alive > 0) items.push({ level: 'info', icon: 'bi-clock-history', text: `${name}: day ${st.day} — past the planned ${st.cycleDays}-day cycle, think about selling`, href: `#/flocks/${f.id}`, key: 'cycle' });
    }
    for (const v of pendingVaccines()) {
      const f = S.get('flocks', v.flockId); const state = vaccineState(v);
      if (state === 'late') items.unshift({ level: 'bad', icon: 'bi-shield-exclamation', text: `${flockName(f)}: ${v.name} was due ${daysBetween(v.dueDate, t0)} day(s) ago`, href: '#/health', key: 'vac' });
      else if (state === 'today') items.unshift({ level: 'warn', icon: 'bi-shield-plus', text: `${flockName(f)}: ${v.name} is due today`, href: '#/health', key: 'vac' });
    }
    const stock = stockLevels();
    if (activeFlocks().length && stock.feed.daysLeft !== null && stock.feed.daysLeft < 2) {
      items.push({ level: stock.feed.left <= 0 ? 'bad' : 'warn', icon: 'bi-basket2', text: `Feed will last only ${round1(Math.max(0, stock.feed.daysLeft))} day(s) (${round1(Math.max(0, stock.feed.left))} bags left)`, href: '#/stock', key: 'feed' });
    }
    const order = { bad: 0, warn: 1, info: 2 };
    return items.sort((a, b) => order[a.level] - order[b.level]);
  });
}

// ---------- team ----------
// Everyone counts as present unless marked otherwise, so only exceptions need to be entered.
export const ATT_VALUE = { present: 1, half: 0.5, leave: 1, absent: 0 };
export function monthAttendance(employeeId, key) {
  const days = daysInMonth(key);
  const marks = new Map(S.all('attendance').filter((a) => a.employeeId === employeeId && a.date.startsWith(key)).map((a) => [a.date, a.status]));
  const emp = S.get('employees', employeeId);
  const t0 = today(); const counts = { present: 0, absent: 0, leave: 0, half: 0, upcoming: 0 };
  for (let d = 1; d <= days; d++) {
    const date = `${key}-${String(d).padStart(2, '0')}`;
    if (emp?.joinDate && date < emp.joinDate) continue;
    if (emp?.leftDate && date > emp.leftDate) continue;
    if (date > t0) { counts.upcoming++; continue; }
    counts[marks.get(date) || 'present']++;
  }
  return { days, counts, marks };
}
export function monthEarned(employeeId, key) {
  const emp = S.get('employees', employeeId); if (!emp) return 0;
  const { days, counts } = monthAttendance(employeeId, key);
  const worked = counts.present + counts.leave + counts.half * 0.5; // days still to come this month are not earned yet
  return Math.round(((emp.salary || 0) / days) * worked);
}
export function employeeLedger(employeeId) {
  const emp = S.get('employees', employeeId); if (!emp) return null;
  const start = emp.joinDate || '2000-01-01';
  const first = monthKey(start); const last = monthKey(today());
  let earned = 0; const months = [];
  for (let k = first; k <= last;) {
    const e = monthEarned(employeeId, k);
    earned += e; months.push({ key: k, earned: e });
    const [y, m] = k.split('-').map(Number);
    k = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }
  const paid = S.all('txns').filter((t) => t.employeeId === employeeId && t.kind === 'expense');
  const taken = sum(paid, (t) => t.amount);
  return { emp, earned, taken, payable: earned - taken + (emp.openingBalance || 0), months, payments: paid.sort((a, b) => b.date.localeCompare(a.date)) };
}

// ---------- partners ----------
export function partnerLedger(partnerId) {
  const p = S.get('partners', partnerId); if (!p) return null;
  const caps = S.all('txns').filter((t) => t.kind === 'capital' && t.partnerId === partnerId);
  const put = sum(caps.filter((t) => t.dir !== 'out'), (t) => t.amount);
  const took = sum(caps.filter((t) => t.dir === 'out'), (t) => t.amount);
  const closed = S.all('flocks').filter((f) => f.status === 'closed' && (!p.farmId || f.farmId === p.farmId) && (!p.since || f.closedDate >= p.since));
  const shares = closed.map((f) => { const fin = flockFinance(f.id); return { flock: f, profit: fin.profit, share: (fin.profit * (p.sharePct || 0)) / 100 }; });
  const profitShare = sum(shares, (x) => x.share);
  return { partner: p, put, took, profitShare, shares, caps, balance: put - took + profitShare };
}

// ---------- compare ----------
export function flockRows(list = S.scoped('flocks')) {
  return list.map((f) => { const fin = flockFinance(f.id); return { f, fin, st: fin.stats }; }).sort((a, b) => b.f.placedDate.localeCompare(a.f.placedDate));
}
