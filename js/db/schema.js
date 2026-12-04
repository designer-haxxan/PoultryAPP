// IndexedDB schema. All business data is small enough to be held in memory (see services/store.js),
// so the stores only carry the few indexes that make backups and cascades cheap.
export const DB_NAME = 'poultry_munshi';
export const DB_VERSION = 1;

// Collections that make up the business data (all included in backups).
export const DATA_STORES = [
  'farms', 'houses', 'flocks', 'logs', 'vaccines', 'cases', 'parties', 'accounts', 'txns',
  'employees', 'attendance', 'assets', 'partners', 'rates', 'meta',
];

const STORES = {
  meta: { keyPath: 'key', indexes: {} },
  farms: { indexes: {} },
  houses: { indexes: { farmId: 'farmId' } },
  flocks: { indexes: { farmId: 'farmId', status: 'status' } },
  logs: { indexes: { flockId: 'flockId', date: 'date' } },
  vaccines: { indexes: { flockId: 'flockId', dueDate: 'dueDate' } },
  cases: { indexes: { flockId: 'flockId' } },
  parties: { indexes: {} },
  accounts: { indexes: {} },
  txns: { indexes: { kind: 'kind', date: 'date', flockId: 'flockId', partyId: 'partyId' } },
  employees: { indexes: { farmId: 'farmId' } },
  attendance: { indexes: { employeeId: 'employeeId', date: 'date' } },
  assets: { indexes: { farmId: 'farmId' } },
  partners: { indexes: {} },
  rates: { indexes: { date: 'date' } },
};

export function upgrade(db, oldVersion, t) {
  if (oldVersion < 1) {
    for (const [name, def] of Object.entries(STORES)) {
      const os = db.createObjectStore(name, { keyPath: def.keyPath || 'id' });
      for (const [idx, path] of Object.entries(def.indexes)) os.createIndex(idx, path, { unique: false });
    }
    t.objectStore('meta').put({ key: 'schemaVersion', value: 1 });
    t.objectStore('meta').put({ key: 'createdAt', value: new Date().toISOString() });
  }
  // Future migrations: if (oldVersion < 2) { ... }
}
