// Two layers. (1) The ACCOUNT: username + password checked once online by the eposwala login API; the
// session { token, expiresAt, username } is kept so the app works offline until it expires. One account is
// bound server-side to one phone (deviceId). (2) The PEOPLE using that phone: owner, munshi, worker...
// each with a role and an optional PIN, kept locally.
// Local, offline sign-in: people who use this device (owner, partner, munshi, doctor, worker) each have a role
// and an optional PIN. There is no server, so this protects the app from casual use on a shared phone;
// it is not a security boundary against someone who can open the browser's developer tools.
import { uuid, AppError, nowISO } from '../core/utils.js';
import { CONFIG } from '../config.js';

const USERS_KEY = 'pm.users';
const SESSION_KEY = 'pm.session';

export const ROLES = {
  owner: 'Owner',
  partner: 'Partner',
  munshi: 'Munshi / Supervisor',
  doctor: 'Poultry doctor',
  worker: 'Worker',
};
export const ROLE_INFO = {
  owner: 'Everything, including settings, users and backups.',
  partner: 'Sees all money, flocks and reports. Cannot delete records or change settings.',
  munshi: 'Daily logs, flocks, health, stock, and adding expenses and purchases. Does not see profit.',
  doctor: 'Health and vaccines, and can see daily logs and flocks.',
  worker: 'Only fills in the daily log.',
};

const MUNSHI = ['daily.edit', 'flock.view', 'health.edit', 'stock.view', 'expense.add', 'purchase.add', 'attendance.edit', 'rates.edit', 'party.view'];
const PERMISSIONS = {
  owner: ['*'],
  partner: ['daily.edit', 'flock.view', 'flock.edit', 'health.edit', 'stock.view', 'expense.add', 'purchase.add', 'sale.add', 'cash.add', 'attendance.edit',
    'rates.edit', 'party.view', 'party.edit', 'money.view', 'money.edit', 'report.view', 'team.view', 'assets.edit', 'partner.view', 'team.edit'],
  munshi: MUNSHI,
  doctor: ['daily.view', 'flock.view', 'health.edit', 'stock.view'],
  worker: ['daily.edit', 'flock.view'],
};

let current = null;

const readUsers = () => { try { return JSON.parse(localStorage.getItem(USERS_KEY) || '[]'); } catch { return []; } };
const writeUsers = (u) => localStorage.setItem(USERS_KEY, JSON.stringify(u));

async function hashPin(pin, salt) {
  const text = `${salt}:${pin}`;
  if (crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 5381; for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return String(h);
}

export const users = () => readUsers().map(({ id, name, role, hasPin, createdAt }) => ({ id, name, role, hasPin, createdAt }));
export const hasUsers = () => readUsers().length > 0;
export const user = () => current;

export async function createUser({ name, role = 'owner', pin = '' }) {
  name = String(name || '').trim();
  if (!name) throw new AppError('Please enter a name.');
  if (!ROLES[role]) throw new AppError('Unknown role.');
  if (pin && !/^\d{4,6}$/.test(pin)) throw new AppError('PIN must be 4 to 6 digits.');
  if (!pin && role !== 'owner') throw new AppError('Give this person a PIN (4 to 6 digits).');
  const list = readUsers();
  if (list.some((u) => u.name.toLowerCase() === name.toLowerCase())) throw new AppError('Someone with this name already exists.');
  const u = { id: uuid(), name, role, hasPin: !!pin, createdAt: nowISO() };
  if (pin) { u.salt = uuid(); u.pinHash = await hashPin(pin, u.salt); }
  list.push(u); writeUsers(list);
  return u;
}

export async function changePin(id, pin) {
  if (pin && !/^\d{4,6}$/.test(pin)) throw new AppError('PIN must be 4 to 6 digits.');
  const list = readUsers(); const u = list.find((x) => x.id === id);
  if (!u) throw new AppError('User not found.');
  if (!pin && u.role !== 'owner') throw new AppError('Only the owner can work without a PIN.');
  u.hasPin = !!pin;
  if (pin) { u.salt = uuid(); u.pinHash = await hashPin(pin, u.salt); } else { delete u.salt; delete u.pinHash; }
  writeUsers(list);
}

export function setRole(id, role) {
  if (!ROLES[role]) throw new AppError('Unknown role.');
  const list = readUsers(); const u = list.find((x) => x.id === id);
  if (!u) throw new AppError('User not found.');
  if (u.role === 'owner' && role !== 'owner' && list.filter((x) => x.role === 'owner').length < 2) throw new AppError('There must be at least one owner.');
  if (!u.hasPin && role !== 'owner') throw new AppError('Give this person a PIN first.');
  u.role = role; writeUsers(list);
  if (current?.id === id) current = { ...current, role };
}

export function removeUser(id) {
  const list = readUsers(); const u = list.find((x) => x.id === id);
  if (!u) return;
  if (u.role === 'owner' && list.filter((x) => x.role === 'owner').length < 2) throw new AppError('There must be at least one owner.');
  writeUsers(list.filter((x) => x.id !== id));
  if (current?.id === id) logout();
}

export async function login(id, pin = '') {
  const u = readUsers().find((x) => x.id === id);
  if (!u) throw new AppError('User not found.');
  if (u.hasPin && (await hashPin(String(pin), u.salt)) !== u.pinHash) throw new AppError('Wrong PIN. Try again.');
  current = { id: u.id, name: u.name, role: u.role };
  // PIN users sign in again whenever the app is reopened; users without a PIN stay signed in on this device.
  (u.hasPin ? sessionStorage : localStorage).setItem(SESSION_KEY, u.id);
  if (u.hasPin) localStorage.removeItem(SESSION_KEY);
  return current;
}

export function restoreSession() {
  const id = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
  const u = id && readUsers().find((x) => x.id === id);
  if (!u) { current = null; return null; }
  current = { id: u.id, name: u.name, role: u.role };
  return current;
}

export function logout() {
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  current = null;
}

export function can(perm) {
  if (!current) return false;
  const p = PERMISSIONS[current.role] || [];
  return p.includes('*') || p.includes(perm);
}
export const canAny = (...perms) => perms.some(can);
// Money figures (profit, balances) are hidden from roles without money.view.
export const seesMoney = () => can('money.view');
export function require(perm) {
  if (!can(perm)) throw new AppError('You do not have permission for this action.', 'FORBIDDEN');
}

// Backups carry the people list (with salted PIN hashes) so a restore on a new phone keeps the team.
export const exportUsers = () => readUsers();
export function importUsers(list) {
  if (!Array.isArray(list) || !list.length) return;
  writeUsers(list);
}

// ---------- Account (eposwala login API) ----------
// POST {AUTH_API_BASE}/login  { username, password, deviceId }
// 2xx -> { token, expiresAt (unix ms), username }     !2xx -> { error: <code> }
const ACCOUNT_KEY = 'pm.account';
const DEVICE_KEY = 'minipos.deviceId'; // shared by every app on this origin: the server binds the account to the phone

const API_ERRORS = {
  missing_fields: 'Enter your username and password.',
  invalid_credentials: 'Wrong username or password.',
  device_mismatch: () => `This account is already active on another phone. Call ${CONFIG.SUPPORT_PHONE} for help.`,
  account_disabled: () => `This account has been disabled. Call ${CONFIG.SUPPORT_PHONE} for help.`,
  account_expired: () => `This account has expired. Call ${CONFIG.SUPPORT_PHONE} to renew it.`,
  demo_expired: () => `The trial has ended. Call ${CONFIG.SUPPORT_PHONE} to continue.`,
  too_many_attempts: 'Too many tries. Wait a few minutes and try again.',
  password_expired: 'That password is old. Ask for the current one.',
};
const API_GENERIC = 'Login failed. Try again.';

export function deviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

const readAccount = () => { try { return JSON.parse(localStorage.getItem(ACCOUNT_KEY) || 'null'); } catch { return null; } };
const accountOk = (a) => !!(a && typeof a.token === 'string' && a.token && typeof a.username === 'string' && Number(a.expiresAt) > Date.now());

export const account = () => { const a = readAccount(); return accountOk(a) ? { username: a.username, expiresAt: Number(a.expiresAt) } : null; };
export const accountToken = () => { const a = readAccount(); return accountOk(a) ? a.token : ''; };
export const hasAccount = () => accountOk(readAccount());
export const accountExpired = () => { const a = readAccount(); return !!a && !accountOk(a); };

export async function loginAccount(username, password) {
  username = String(username ?? '').trim(); password = String(password ?? '');
  if (!username || !password) throw new AppError(API_ERRORS.missing_fields);
  if (!navigator.onLine) throw new AppError('Internet is needed to sign in. After that the app works offline.');
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 20000);
  let res;
  try {
    res = await fetch(`${CONFIG.AUTH_API_BASE}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, deviceId: deviceId() }), credentials: 'omit', cache: 'no-store', signal: ctrl.signal });
  } catch { throw new AppError('Could not reach the login server. Check your internet and try again.'); } finally { clearTimeout(timer); }
  let data = null; try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) { const m = API_ERRORS[data?.error]; throw new AppError(typeof m === 'function' ? m() : m || API_GENERIC); }
  const a = { token: data?.token, expiresAt: Number(data?.expiresAt), username: data?.username || username };
  if (!accountOk(a)) throw new AppError(API_GENERIC);
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(a));
  return { username: a.username, expiresAt: a.expiresAt };
}

// Sign out of the account on this phone (the server keeps the phone binding). Also locks the local person.
export function signOutAccount() { localStorage.removeItem(ACCOUNT_KEY); logout(); }
