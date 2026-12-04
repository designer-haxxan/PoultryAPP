// Lightweight settings/preferences stored in LocalStorage (never operational data).
import { EXPENSE_CATS, ASSET_TYPES } from './consts.js';

const KEY = 'pm.settings';

export const DEFAULT_SETTINGS = {
  business: { name: 'My Poultry Farm', owner: '', phone: '', address: '' },
  currency: 'Rs',
  language: 'en',
  theme: 'auto',
  city: 'Lahore',
  // Farm defaults
  feedBagKg: 50,
  fcrMode: 'standing',          // 'standing' = sold + birds still in the shed, 'sold' = sold weight only
  logTimes: 'twice',            // 'once' or 'twice' a day
  brooderFuel: 'diesel',        // 'diesel' | 'gas' | 'none'
  goalWeight: 2200,             // grams
  cycleDays: 38,
  freeChickPct: 2,
  // Lists the user can extend
  expenseCats: [...EXPENSE_CATS],
  assetTypes: [...ASSET_TYPES],
  saleCats: [],                 // custom sale categories (type "other")
  purchaseCats: [],             // custom purchase categories (type "other")
  feedCompanies: ['Hi-Tech', 'Big Bird', 'Islamabad Feeds', 'Sadiq', 'Grand', 'Mukhtar'],
  hatcheries: [],
  whatsapp: { countryCode: '92', ownerPhone: '' },
};

function merge(base, over) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const k of Object.keys(over || {})) {
    const v = over[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  }
  return out;
}

let cache = null;
export function getSettings() {
  if (!cache) {
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { stored = {}; }
    cache = merge(DEFAULT_SETTINGS, stored);
  }
  return cache;
}

export function saveSettings(patch) {
  cache = merge(getSettings(), patch);
  localStorage.setItem(KEY, JSON.stringify(cache));
  document.dispatchEvent(new CustomEvent('settings:changed', { detail: cache }));
  return cache;
}

export function replaceSettings(all) {
  cache = merge(DEFAULT_SETTINGS, all || {});
  localStorage.setItem(KEY, JSON.stringify(cache));
  document.dispatchEvent(new CustomEvent('settings:changed', { detail: cache }));
}

// Small per-device preference helpers
export const pref = {
  get(k, d = null) { try { const v = localStorage.getItem('pm.pref.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pm.pref.' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
  del(k) { try { localStorage.removeItem('pm.pref.' + k); } catch { /* ignore */ } },
};

export function applyTheme() {
  const t = getSettings().theme;
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-bs-theme', dark ? 'dark' : 'light');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#17120d' : '#c2570c');
}
