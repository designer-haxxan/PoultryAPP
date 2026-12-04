// In-memory data store backed by IndexedDB.
// A farm's whole history is small (a few thousand records), so everything is loaded once at start-up and
// derived figures are computed from memory (see calc.js). Every write goes to IndexedDB first and then
// updates the in-memory copy, so the two never disagree. Multi-record changes run in ONE transaction.
import * as idb from '../db/idb.js';
import { DATA_STORES } from '../db/schema.js';
import { uuid, nowISO, AppError } from '../core/utils.js';
import { pref } from '../core/settings.js';
import * as Auth from './auth.js';

export const STORES = DATA_STORES.filter((s) => s !== 'meta');
const FARM_SCOPED = new Set(['houses', 'flocks', 'txns', 'employees', 'assets']);

const data = {};
const maps = {};
let ver = 0;

export const version = () => ver;
export const all = (store) => data[store] || [];
export const get = (store, id) => (id ? maps[store]?.get(id) || null : null);

function index(store, list) { data[store] = list; maps[store] = new Map(list.map((r) => [r.id, r])); }
function apply(store, rec) {
  const m = maps[store];
  if (m.has(rec.id)) { const i = data[store].findIndex((r) => r.id === rec.id); data[store][i] = rec; } else data[store].push(rec);
  m.set(rec.id, rec);
}
function unapply(store, id) {
  if (!maps[store].delete(id)) return;
  const i = data[store].findIndex((r) => r.id === id);
  if (i >= 0) data[store].splice(i, 1);
}

let notifyQueued = false;
function changed() {
  ver++;
  if (notifyQueued) return;
  notifyQueued = true;
  queueMicrotask(() => { notifyQueued = false; document.dispatchEvent(new CustomEvent('data:changed')); });
}

export async function load() {
  const out = await idb.read(STORES, async (t) => {
    const o = {};
    for (const s of STORES) o[s] = await t.getAll(s);
    return o;
  });
  for (const s of STORES) index(s, out[s]);
  ver++;
}

// ---------- farms ----------
export const farms = () => all('farms');
export function activeFarmId() {
  const list = farms();
  if (list.length <= 1) return list[0]?.id || null;
  const p = pref.get('farm', 'all');
  return p === 'all' || list.some((f) => f.id === p) ? p : 'all';
}
export const setActiveFarm = (id) => { pref.set('farm', id); ver++; document.dispatchEvent(new CustomEvent('data:changed')); };
// Farm used for new records when "All farms" is selected.
export const writeFarmId = () => { const a = activeFarmId(); return a && a !== 'all' ? a : farms()[0]?.id || null; };
export const inScope = (rec) => { const a = activeFarmId(); return a === 'all' || !rec.farmId || rec.farmId === a; };
export const scoped = (store) => all(store).filter(inScope);

// ---------- writes ----------
export function stamp(store, rec) {
  const now = nowISO();
  const existing = rec.id ? get(store, rec.id) : null;
  const r = { ...rec, id: rec.id || uuid(), createdAt: existing?.createdAt || rec.createdAt || now, updatedAt: now };
  if (FARM_SCOPED.has(store) && !r.farmId) r.farmId = writeFarmId();
  if (!existing) r.createdBy = rec.createdBy || Auth.user()?.name || '';
  return r;
}

// ops: [{ store, put: record } | { store, del: id }]. Records in `put` should come from stamp().
export async function batch(ops) {
  if (!ops.length) return;
  const stores = [...new Set(ops.map((o) => o.store))];
  await idb.write(stores, async (t) => {
    for (const o of ops) { if (o.del !== undefined) await t.delete(o.store, o.del); else await t.put(o.store, o.put); }
  });
  for (const o of ops) { if (o.del !== undefined) unapply(o.store, o.del); else apply(o.store, o.put); }
  changed();
}

export async function save(store, rec) {
  const r = stamp(store, rec);
  await batch([{ store, put: r }]);
  return r;
}

export async function remove(store, id) { await batch([{ store, del: id }]); }

// ---------- deletes that keep the books consistent ----------
export async function removeFlock(id) {
  const ops = [{ store: 'flocks', del: id }];
  for (const l of all('logs')) if (l.flockId === id) ops.push({ store: 'logs', del: l.id });
  for (const v of all('vaccines')) if (v.flockId === id) ops.push({ store: 'vaccines', del: v.id });
  for (const c of all('cases')) if (c.flockId === id) ops.push({ store: 'cases', del: c.id });
  // Money records stay (they are real bills) but no longer belong to a flock.
  for (const t of all('txns')) if (t.flockId === id) ops.push({ store: 'txns', put: stamp('txns', { ...t, flockId: null }) });
  await batch(ops);
}

export async function removeHouse(id) {
  if (all('flocks').some((f) => f.houseId === id)) throw new AppError('This house has flocks. Delete or move them first.');
  await remove('houses', id);
}

export async function removeParty(id) {
  const n = all('txns').filter((t) => t.partyId === id || t.fromPartyId === id || t.toPartyId === id).length;
  if (n) throw new AppError(`This party has ${n} record(s). Mark it as inactive instead of deleting it.`);
  await remove('parties', id);
}

export async function removeAccount(id) {
  const used = all('txns').some((t) => t.accountId === id || t.fromAccountId === id || t.toAccountId === id);
  if (used) throw new AppError('This account has entries. Mark it as inactive instead of deleting it.');
  await remove('accounts', id);
}

export async function removeEmployee(id) {
  if (all('txns').some((t) => t.employeeId === id)) throw new AppError('This employee has salary entries. Mark them as "left" instead of deleting.');
  const ops = [{ store: 'employees', del: id }];
  for (const a of all('attendance')) if (a.employeeId === id) ops.push({ store: 'attendance', del: a.id });
  await batch(ops);
}

// ---------- first-run seeding ----------
export async function seedFarm({ farmName, accountName = 'Cash in Hand' }) {
  const farm = stamp('farms', { name: farmName });
  const house = stamp('houses', { name: 'House 1', farmId: farm.id, capacity: 0 });
  const cash = stamp('accounts', { name: accountName, type: 'cash', openingBalance: 0, active: true });
  await batch([{ store: 'farms', put: farm }, { store: 'houses', put: house }, { store: 'accounts', put: cash }]);
  return farm;
}

// Replace everything (used by restore and "clear demo data").
export async function replaceAll(payload) {
  await idb.write(DATA_STORES, async (t) => {
    for (const s of DATA_STORES) {
      await t.clear(s);
      for (const r of payload[s] || []) await t.put(s, r);
    }
  });
  await load();
  changed();
}

export async function exportAll() {
  return idb.read(DATA_STORES, async (t) => {
    const o = {};
    for (const s of DATA_STORES) o[s] = await t.getAll(s);
    return o;
  });
}
