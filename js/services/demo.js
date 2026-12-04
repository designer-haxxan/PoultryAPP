// Sample farm so a new user can look around before entering real data. All figures are made up.
// Everything is dated relative to today so the app looks alive whenever it is opened.
import { today, addDays } from '../core/utils.js';
import { getSettings, pref } from '../core/settings.js';
import { VACCINE_PROGRAMS, curveWeight } from '../core/consts.js';
import * as S from './store.js';

// Small seeded random generator so the sample farm is the same every time.
function rng(seed) { let a = seed; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export async function loadDemo() {
  const R = rng(20240607); const t0 = today(); const ops = []; const farm = S.farms()[0];
  const put = (store, rec) => { const r = S.stamp(store, { farmId: farm.id, ...rec }); ops.push({ store, put: r }); return r; };
  const bagKg = 50; const feedRate = 8800; const layerRate = 8300;

  // ---- people, accounts, rates ----
  const cash = S.all('accounts')[0];
  put('accounts', { ...cash, openingBalance: 1800000, openingDate: addDays(t0, -75) });
  const bank = put('accounts', { name: 'HBL Account', type: 'bank', details: 'Main branch', openingBalance: 4500000, openingDate: addDays(t0, -75), active: true });
  put('accounts', { name: 'Munshi Ali cash', type: 'munshi', openingBalance: 0, active: true });
  const party = (name, type, phone, address) => put('parties', { name, type, phone, address, openingBalance: 0, active: true });
  const rana = party('Rana Broiler Mandi', 'customer', '0300 1112233', 'Lahore');
  const madina = party('Al-Madina Chicken Shop', 'customer', '0321 4455667', 'Lahore');
  const eggs = party('Bilal Egg Traders', 'customer', '0333 7788990', 'Faisalabad');
  const feedDealer = party('Ch. Aslam Feed Dealer', 'supplier', '0345 1234567', 'Sheikhupura');
  const hatchery = party('Jadeed Hatchery', 'supplier', '0301 9876543', 'Lahore');
  const vet = party('Dr. Imran Vet Store', 'supplier', '0312 5551234', 'Lahore');
  const city = getSettings().city;
  for (let i = 12; i >= 0; i--) {
    const d = addDays(t0, -i); const wave = Math.sin(i / 2.2) * 8 + (12 - i) * 1.2;
    put('rates', { id: `${city}_${d}`, farmId: undefined, city, date: d, values: { broiler: Math.round(402 + wave), whiteEgg: Math.round(228 + wave / 3), brownEgg: Math.round(246 + wave / 3), broilerChick: Math.round(96 + wave / 2), whiteLayer: Math.round(330 + wave) } });
  }

  // ---- houses ----
  const h1 = S.all('houses')[0]; put('houses', { ...h1, name: 'Shed 1', capacity: 4500 });
  const h2 = put('houses', { name: 'Shed 2', capacity: 4000 }); const h3 = put('houses', { name: 'Layer shed', capacity: 2500 });

  const txn = (rec) => put('txns', rec);
  const feedPerBird = (d) => Math.min(145, 10 + 3.4 * d); // grams per bird per day

  // Build one broiler flock: daily logs, feed, medicine, vaccines, money.
  function broiler({ house, placedAgo, birds, days, closed, label, sales = [] }) {
    const placed = addDays(t0, -placedAgo); const free = Math.round(birds * 0.02); const maxD = closed ? days : placedAgo;
    const f = put('flocks', { name: label, type: 'broiler', houseId: house.id, placedDate: placed, birdsBought: birds, freeBirds: free, goalWeight: 2200, cycleDays: 38, status: closed ? 'closed' : 'active',
      closedDate: closed ? addDays(placed, days - 1) : null, closing: closed ? { deduction: 85000, remaining: 0, note: 'Left-over feed kept for the next flock' } : null, hatchery: hatchery.id });
    txn({ kind: 'purchase', purchaseType: 'chicks', category: 'Chicks', date: placed, flockId: f.id, partyId: hatchery.id, qty: birds, unit: 'chicks', rate: 95, amount: birds * 95, paid: birds * 95, accountId: bank.id, details: { freeBirds: free } });
    let alive = birds + free; const feedByDay = [];
    const goalW = (d) => Math.round((curveWeight(d) * 2200) / curveWeight(38));
    for (let d = 1; d <= maxD; d++) {
      const date = addDays(placed, d - 1);
      const mort = d <= 7 ? 0.0016 : d <= 14 ? 0.0007 : 0.0004; let dead = Math.round(alive * mort * (0.6 + R() * 0.9));
      if (!closed && d === maxD - 1) dead = Math.round(alive * 0.0062); // one bad day so the alert shows
      alive -= dead;
      for (const sl of sales.filter((x) => x.day === d)) {
        const n = sl.birds === 'rest' ? alive : Math.min(alive, sl.birds); alive -= n;
        const kg = Math.round((n * goalW(d)) / 1000); const amount = kg * sl.rate; const paid = Math.round(amount * sl.paidPct);
        txn({ kind: 'sale', saleType: 'birds', category: 'Live birds', date, flockId: f.id, partyId: sl.party.id, qty: kg, unit: 'kg', rate: sl.rate, amount, paid, accountId: paid ? bank.id : null,
          details: { birds: n, kg, vehicle: sl.vehicle, driver: sl.driver, billNo: `S-${date.slice(5)}` } });
      }
      const feed = (alive * feedPerBird(d)) / 1000 / bagKg; feedByDay.push(feed);
      if (!closed && d === 9) continue; // one missed day in the log
      const meds = d === 5 ? [{ name: 'ND Lasota vaccine', qty: Math.round(birds / 1000) + 1, unit: 'vial' }] : d === 10 || d === 17 ? [{ name: 'IBD vaccine', qty: Math.round(birds / 1000) + 1, unit: 'vial' }] : d >= 12 && d <= 15 ? [{ name: 'Vitamin + electrolyte', qty: 2, unit: 'pack' }] : [];
      put('logs', { id: `${f.id}_${date}`, flockId: f.id, date, deathsAM: Math.ceil(dead / 2), deathsPM: Math.floor(dead / 2), culls: 0, feedDay: Math.round(feed * 0.55 * 2) / 2, feedNight: Math.round(feed * 0.45 * 2) / 2,
        weight: d % 3 === 0 || d >= 25 ? Math.round(goalW(d) * (0.97 + R() * 0.05)) : 0, water: Math.round(alive * 0.2), diesel: 0, brooder: d <= 14 ? 6 : 0, meds, note: '' });
    }
    // feed bought in lots a few days ahead; a running flock also has the next few days in the store
    const plan = feedByDay.slice();
    if (!closed) for (let d = maxD + 1; d <= maxD + 5; d++) plan.push((alive * feedPerBird(d)) / 1000 / bagKg);
    let lot = 0;
    for (const d of [1, 7, 13, 19, 25, 31, 37]) {
      if (d > plan.length) break;
      const bagsNeeded = plan.slice(d - 1, d + 5).reduce((a, x) => a + x, 0);
      const bags = Math.max(5, Math.round(bagsNeeded / 5) * 5); lot += 1;
      const amount = Math.round(bags * (feedRate + (lot % 3) * 60)); const paid = lot % 3 === 0 ? Math.round(amount * 0.5) : amount;
      txn({ kind: 'purchase', purchaseType: 'feed', category: 'Feed', date: addDays(placed, d - 1), flockId: f.id, partyId: feedDealer.id, qty: bags, unit: 'bags', rate: Math.round(amount / bags), amount, paid, accountId: bank.id,
        details: { bags, company: lot % 2 ? 'Hi-Tech' : 'Big Bird', product: d < 8 ? 'Starter' : d < 24 ? 'Grower' : 'Finisher', entry: { qty: bags, unit: 'bags', rate: Math.round(amount / bags) }, billNo: `FD-${200 + lot}` } });
    }
    const k = Math.round(birds / 1000);
    const lines = [{ name: 'ND Lasota vaccine', qty: k * 2 + 2, unit: 'vial', rate: 1200 }, { name: 'IBD vaccine', qty: k * 2 + 2, unit: 'vial', rate: 1500 }, { name: 'Vitamin + electrolyte', qty: 8, unit: 'pack', rate: 650 }];
    const medAmt = lines.reduce((a, l) => a + l.qty * l.rate, 0);
    txn({ kind: 'purchase', purchaseType: 'medicine', category: 'Medicine & vaccine', date: addDays(placed, 3), flockId: f.id, partyId: vet.id, qty: lines.reduce((a, l) => a + l.qty, 0), unit: 'items', amount: medAmt, paid: medAmt, accountId: cash.id, details: { lines } });
    txn({ kind: 'purchase', purchaseType: 'fuel', category: 'Diesel', date: addDays(placed, 2), flockId: f.id, qty: 200, unit: 'litre', rate: 285, amount: 57000, paid: 57000, accountId: cash.id, details: { fuel: 'Diesel', litres: 200 } });
    for (const p of VACCINE_PROGRAMS.broiler) {
      const due = addDays(placed, p.day - 1); const done = due < t0;
      put('vaccines', { flockId: f.id, name: p.name, route: p.route, day: p.day, dueDate: due, status: done ? 'done' : 'pending', doneDate: done ? due : null });
    }
    return f;
  }

  const fa = broiler({ house: h1, placedAgo: 55, birds: 4000, days: 40, closed: true, label: 'Shed 1 · Batch 14',
    sales: [{ day: 36, birds: 1500, rate: 408, party: rana, paidPct: 1, vehicle: 'LES-4521', driver: 'Usman' }, { day: 38, birds: 1400, rate: 412, party: madina, paidPct: 1, vehicle: 'LEB-1187', driver: 'Shafiq' },
      { day: 40, birds: 'rest', rate: 415, party: rana, paidPct: 0.6, vehicle: 'LES-4521', driver: 'Usman' }] });
  put('cases', { flockId: fa.id, date: addDays(t0, -55 + 16), symptoms: 'Sneezing and watery eyes', disease: 'CRD (suspected)', affected: 120, treatment: 'Doxycycline in water for 4 days', status: 'resolved' });
  broiler({ house: h2, placedAgo: 20, birds: 3500, days: 20, closed: false, label: 'Shed 2 · Batch 15' });

  // ---- layer flock ----
  const lPlaced = addDays(t0, -160); const lf = put('flocks', { name: 'Layer shed · White', type: 'layer', houseId: h3.id, placedDate: lPlaced, birdsBought: 2000, freeBirds: 40, status: 'active', hatchery: hatchery.id });
  txn({ kind: 'purchase', purchaseType: 'chicks', category: 'Chicks', date: lPlaced, flockId: lf.id, partyId: hatchery.id, qty: 2000, unit: 'chicks', rate: 135, amount: 270000, paid: 270000, accountId: bank.id, details: { freeBirds: 40 } });
  let lAlive = 2040; let eggTotal = 0; const lFeed = [];
  for (let d = 1; d <= 160; d++) {
    const date = addDays(lPlaced, d - 1); if (date >= t0) break;
    const dead = R() < 0.35 ? 1 : 0; lAlive -= dead;
    const hdp = d < 126 ? 0 : Math.min(0.9, 0.12 + (d - 126) * 0.026); const n = Math.round(lAlive * hdp * (0.97 + R() * 0.05)); eggTotal += n;
    const feed = (lAlive * (d < 126 ? 45 + d * 0.25 : 105)) / 1000 / bagKg; lFeed.push(feed);
    put('logs', { id: `${lf.id}_${date}`, flockId: lf.id, date, deathsAM: dead, deathsPM: 0, culls: 0, feedDay: Math.round(feed * 0.6 * 2) / 2, feedNight: Math.round(feed * 0.4 * 2) / 2, weight: 0, water: Math.round(lAlive * 0.25), diesel: 0, brooder: 0,
      eggs: n ? { large: Math.round(n * 0.55), medium: Math.round(n * 0.3), small: Math.round(n * 0.08), cracked: Math.round(n * 0.03), broken: Math.round(n * 0.01), dirty: Math.round(n * 0.03) } : undefined, eggWeight: n ? 58 : 0, meds: [], note: '' });
  }
  for (let d = 1; d <= lFeed.length; d += 14) {
    const proj = lFeed.slice(d - 1, d + 13); while (proj.length < 14) proj.push((lAlive * 105) / 1000 / bagKg);
    const bags = Math.max(5, Math.round(proj.reduce((a, x) => a + x, 0) / 5) * 5); const amount = bags * layerRate;
    txn({ kind: 'purchase', purchaseType: 'feed', category: 'Feed', date: addDays(lPlaced, d - 1), flockId: lf.id, partyId: feedDealer.id, qty: bags, unit: 'bags', rate: layerRate, amount, paid: amount, accountId: bank.id,
      details: { bags, company: 'Sadiq', product: d < 126 ? 'Grower' : 'Layer feed', entry: { qty: bags, unit: 'bags', rate: layerRate } } });
  }
  for (const p of VACCINE_PROGRAMS.layer) { const due = addDays(lPlaced, p.day - 1); put('vaccines', { flockId: lf.id, name: p.name, route: p.route, day: p.day, dueDate: due, status: due < t0 ? 'done' : 'pending', doneDate: due < t0 ? due : null }); }
  for (let i = 30; i >= 2; i -= 2) {
    const petis = 10; const rate = 7600 + Math.round(R() * 300);
    txn({ kind: 'sale', saleType: 'eggs', category: 'Eggs', date: addDays(t0, -i), flockId: lf.id, partyId: eggs.id, qty: petis, unit: 'peti', rate, amount: petis * rate, paid: i > 6 ? petis * rate : Math.round(petis * rate * 0.5), accountId: bank.id, details: { eggUnit: 'peti', eggs: petis * 360 } });
  }

  // ---- shared running costs ----
  const exp = (category, date, amount, extra = {}) => txn({ kind: 'expense', category, date, amount, paid: amount, accountId: cash.id, ...extra });
  for (let m = 2; m >= 0; m--) { const d = addDays(t0, -m * 30 - 3); exp('Electricity', d, 118000 + Math.round(R() * 20000)); exp('Labor', addDays(d, 4), 36000); exp('Transport', addDays(d, 6), 24000 + Math.round(R() * 8000)); exp('Gas', addDays(d, 8), 31000); }

  // ---- team ----
  const emp = (name, job, salary) => put('employees', { name, job, salary, joinDate: addDays(t0, -95), status: 'active', openingBalance: 0, phone: '' });
  const e1 = emp('Ali (Munshi)', 'Munshi', 45000); const e2 = emp('Bashir', 'Labour', 32000); const e3 = emp('Imran', 'Guard', 28000);
  put('attendance', { id: `${e2.id}_${addDays(t0, -4)}`, employeeId: e2.id, date: addDays(t0, -4), status: 'absent' });
  put('attendance', { id: `${e3.id}_${addDays(t0, -9)}`, employeeId: e3.id, date: addDays(t0, -9), status: 'half' });
  for (let m = 3; m >= 1; m--) for (const [e, s] of [[e1, 45000], [e2, 32000], [e3, 28000]]) exp('Salary', addDays(t0, -m * 30), s, { employeeId: e.id, details: { salaryKind: 'salary' } });
  exp('Salary', addDays(t0, -2), 10000, { employeeId: e2.id, details: { salaryKind: 'advance' } });

  // ---- partner and assets ----
  const partner = put('partners', { name: 'Ch. Tariq', phone: '0300 5556677', sharePct: 40, since: addDays(t0, -100), note: 'Investor' });
  txn({ kind: 'capital', dir: 'in', partnerId: partner.id, accountId: bank.id, amount: 1500000, date: addDays(t0, -90), note: 'Investment for the new shed' });
  put('assets', { name: '30 kVA generator', type: 'Generator', value: 850000, date: addDays(t0, -300), note: '' });
  put('assets', { name: 'Cooling pad and fans, Shed 2', type: 'Equipment', value: 620000, date: addDays(t0, -200), note: '' });
  put('assets', { name: 'Feed store stock', type: 'Feed stock', value: 150000, date: addDays(t0, -5), note: '' });

  await S.batch(ops);
  pref.set('demo', true);
}

// Erase every farm record and start again with one empty farm. Settings and the team stay.
export async function clearDemo() {
  const name = getSettings().business.name || S.farms()[0]?.name || 'My Poultry Farm';
  await S.replaceAll({});
  await S.seedFarm({ farmName: name });
  pref.del('demo');
}
