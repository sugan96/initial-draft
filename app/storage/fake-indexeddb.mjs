// In-memory stand-in for the parts of IndexedDB that recent.ts and drafts.ts use, for node tests.
// install() puts `indexedDB` and `IDBKeyRange` on globalThis. Keys are strings or arrays of keys, ordered as IndexedDB orders them.

// IndexedDB key order: strings before arrays; arrays compare item by item, a shorter prefix first.
function cmp(a, b) {
  const ra = Array.isArray(a);
  const rb = Array.isArray(b);
  if (ra !== rb) return ra ? 1 : -1;
  if (!ra) return a < b ? -1 : a > b ? 1 : 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = cmp(a[i], b[i]);
    if (c) return c;
  }
  return a.length - b.length;
}

class KeyRange {
  constructor(lower, upper) {
    this.lower = lower;
    this.upper = upper;
  }
  static bound(lower, upper) {
    return new KeyRange(lower, upper);
  }
  includes(k) {
    return cmp(this.lower, k) <= 0 && cmp(k, this.upper) <= 0;
  }
}

// A request that answers on the next tick, as IndexedDB does.
function request(run) {
  const req = {};
  queueMicrotask(() => {
    try {
      req.result = run();
      req.onsuccess?.();
    } catch (e) {
      req.error = e;
      req.onerror?.();
    }
  });
  return req;
}

function store(keyPath) {
  const rows = new Map(); // JSON of the key -> { key, value }
  const keyOf = (v) => (Array.isArray(keyPath) ? keyPath.map((k) => v[k]) : v[keyPath]);
  const clone = (v) => structuredClone(v);
  return {
    rows,
    get: (k) => request(() => clone(rows.get(JSON.stringify(k))?.value)),
    getAll: () => request(() => [...rows.values()].sort((a, b) => cmp(a.key, b.key)).map((r) => clone(r.value))),
    put: (v) => request(() => void rows.set(JSON.stringify(keyOf(v)), { key: keyOf(v), value: clone(v) })),
    delete: (k) =>
      request(() => {
        if (!(k instanceof KeyRange)) return void rows.delete(JSON.stringify(k));
        for (const [id, r] of rows) if (k.includes(r.key)) rows.delete(id);
      }),
  };
}

export function install() {
  const dbs = new Map(); // name -> { version, stores }
  globalThis.IDBKeyRange = KeyRange;
  globalThis.indexedDB = {
    open(name, version) {
      const req = {};
      queueMicrotask(() => {
        let d = dbs.get(name);
        if (!d) dbs.set(name, (d = { version: 0, stores: new Map() }));
        const db = {
          objectStoreNames: { contains: (s) => d.stores.has(s) },
          createObjectStore: (s, { keyPath }) => d.stores.set(s, store(keyPath)),
          deleteObjectStore: (s) => d.stores.delete(s),
          transaction: (s) => ({ objectStore: () => d.stores.get(s) }),
        };
        req.result = db;
        if (version > d.version) {
          d.version = version;
          req.onupgradeneeded?.();
        }
        req.onsuccess?.();
      });
      return req;
    },
  };
}
