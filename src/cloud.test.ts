/**
 * The sync engine against an in-memory stand-in for Firestore shared by several "devices".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppData } from './types';

const fake = vi.hoisted(() => {
  type Data = Record<string, unknown>;
  type Filter = { field: string; value: { ms: number } };
  type Db = { cache: Map<string, Data> };
  type Listener = { fire: () => void };
  /** The server. Change times are stored as { __ts: ms } and read back as Timestamps. */
  const store = new Map<string, Data>();
  const listeners = new Set<Listener>();
  /** Per phone: what its Firestore cache holds (survives closing the app). */
  const caches = new Map<string, Map<string, Data>>();
  const state = { phone: 'A', clock: 1_000_000_000_000, reads: 0 };
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const parent = (path: string) => path.slice(0, path.lastIndexOf('/'));
  const timestamp = (ms: number) => ({ ms, toMillis: () => ms });
  const hydrate = (data: Data | undefined) => {
    if (!data) return undefined;
    const copy = clone(data);
    const ts = copy.updatedAt as { __ts?: number } | undefined;
    if (ts?.__ts) copy.updatedAt = timestamp(ts.__ts);
    return copy;
  };
  const matches = (data: Data, filter?: Filter) =>
    !filter || (((data.updatedAt as { __ts?: number } | undefined)?.__ts ?? 0) > filter.value.ms);
  const docSnap = (path: string, from: Map<string, Data> = store) => ({
    id: path.slice(path.lastIndexOf('/') + 1),
    exists: () => from.has(path),
    data: () => hydrate(from.get(path)),
    ref: { path },
    metadata: { hasPendingWrites: false, fromCache: from !== store },
  });
  /** A server read: counted, and copied into the reading phone's cache. */
  const serverQuery = (db: Db, path: string, filter?: Filter) => {
    const keys = [...store.keys()].filter((k) => parent(k) === path && matches(store.get(k)!, filter));
    state.reads += keys.length;
    keys.forEach((k) => db.cache.set(k, clone(store.get(k)!)));
    return { docs: keys.map((k) => docSnap(k)), metadata: { hasPendingWrites: false, fromCache: false } };
  };
  const cacheQuery = (db: Db, path: string) => ({
    docs: [...db.cache.keys()].filter((k) => parent(k) === path).map((k) => docSnap(k, db.cache)),
    metadata: { hasPendingWrites: false, fromCache: true },
  });
  const notify = () => listeners.forEach((l) => queueMicrotask(l.fire));
  let user: { uid: string; emailVerified: boolean; metadata?: { lastSignInTime?: string } } | null = null;
  const auth: { currentUser: unknown } = { currentUser: null };
  const deleted: string[] = [];
  return {
    store,
    listeners,
    caches,
    state,
    clone,
    timestamp,
    docSnap,
    serverQuery,
    cacheQuery,
    notify,
    setUser: (u: typeof user) => (user = u),
    user: () => user,
    parent,
    auth,
    deleted,
  };
});

vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }));

// Each phone keeps its own data keys; few PBKDF2 rounds keep the tests fast.
vi.mock('./keyStore', () => {
  const keys = new Map<string, unknown>();
  const at = (uid: string) => `${fake.state.phone}:${uid}`;
  return {
    loadKey: (uid: string) => Promise.resolve(keys.get(at(uid)) ?? null),
    saveKey: (uid: string, k: unknown) => Promise.resolve(void keys.set(at(uid), k)),
    forgetKey: (uid: string) => Promise.resolve(void keys.delete(at(uid))),
  };
});
vi.mock('./vault', async (original) => ({ ...(await original<typeof import('./vault')>()), VAULT_ITERATIONS: 1000 }));

vi.mock('firebase/auth', () => ({
  initializeAuth: () => fake.auth,
  deleteUser: (u: { uid: string }) => {
    fake.deleted.push(u.uid);
    return Promise.resolve();
  },
  indexedDBLocalPersistence: {},
  browserLocalPersistence: {},
  browserPopupRedirectResolver: {},
  getRedirectResult: () => Promise.resolve(null),
  onAuthStateChanged: (_auth: unknown, cb: (user: unknown) => void) => {
    const u = fake.user();
    const full = u
      ? { metadata: { lastSignInTime: new Date().toUTCString() }, ...u, email: 'a@b.c', displayName: 'A', providerData: [{ providerId: 'google.com' }] }
      : null;
    fake.auth.currentUser = full;
    queueMicrotask(() => cb(full));
    return () => {};
  },
  GoogleAuthProvider: class {},
  EmailAuthProvider: { credential: () => ({}) },
}));

vi.mock('firebase/firestore', () => {
  type Ref = { path: string; db: { cache: Map<string, Record<string, unknown>> }; filter?: { field: string; value: { ms: number } } };
  const SERVER_TS = { __serverTs: true };
  return {
    initializeFirestore: () => {
      if (!fake.caches.has(fake.state.phone)) fake.caches.set(fake.state.phone, new Map());
      return { cache: fake.caches.get(fake.state.phone)! };
    },
    persistentLocalCache: () => ({}),
    persistentMultipleTabManager: () => ({}),
    memoryLocalCache: () => ({}),
    doc: (base: Ref | Ref['db'], ...segments: string[]) => {
      const db = 'db' in base ? base.db : base;
      const path = ['path' in base ? base.path : '', ...segments].filter(Boolean).join('/');
      return { path, db };
    },
    collection: (db: Ref['db'], ...segments: string[]) => ({ path: segments.join('/'), db }),
    query: (ref: Ref, filter: Ref['filter']) => ({ ...ref, filter }),
    where: (field: string, _op: string, value: { ms: number }) => ({ field, value }),
    Timestamp: { fromMillis: (ms: number) => fake.timestamp(ms) },
    serverTimestamp: () => SERVER_TS,
    getDoc: (ref: Ref) => Promise.resolve(fake.docSnap(ref.path, ref.db.cache)),
    getDocFromServer: (ref: Ref) => {
      fake.state.reads += 1;
      return Promise.resolve(fake.docSnap(ref.path));
    },
    getDocsFromCache: (ref: Ref) => Promise.resolve(fake.cacheQuery(ref.db, ref.path)),
    getDocsFromServer: (ref: Ref) => Promise.resolve(fake.serverQuery(ref.db, ref.path, ref.filter)),
    onSnapshot: (ref: Ref, _opts: unknown, next: (snap: unknown) => void) => {
      const collection = ref.path.split('/').length % 2 === 1;
      const listener = {
        fire: () => next(collection ? fake.serverQuery(ref.db, ref.path, ref.filter) : fake.docSnap(ref.path)),
      };
      fake.listeners.add(listener);
      queueMicrotask(listener.fire);
      return () => fake.listeners.delete(listener);
    },
    writeBatch: (db: Ref['db']) => {
      const ops: (() => void)[] = [];
      return {
        set(ref: Ref, data: Record<string, unknown>, options?: { mergeFields?: string[] }) {
          ops.push(() => {
            const value = fake.clone(data);
            for (const [k, v] of Object.entries(data)) if (v === SERVER_TS) value[k] = { __ts: fake.state.clock };
            const existing = fake.store.get(ref.path) ?? {};
            const next = options?.mergeFields
              ? { ...existing, ...Object.fromEntries(options.mergeFields.map((f) => [f, value[f]])) }
              : value;
            fake.store.set(ref.path, next);
            db.cache.set(ref.path, fake.clone(next));
          });
        },
        delete(ref: Ref | { ref: Ref }) {
          const r = 'ref' in ref ? ref.ref : ref;
          ops.push(() => {
            fake.store.delete(r.path);
            db.cache.delete(r.path);
          });
        },
        commit() {
          // Each commit happens ten minutes after the last one (beyond the safety margin).
          fake.state.clock += 10 * 60 * 1000;
          ops.forEach((op) => op());
          fake.notify();
          return Promise.resolve();
        },
      };
    },
  };
});

const memory = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    keys: () => [...m.keys()],
    clear: () => m.clear(),
  };
};
const localStore = memory();
vi.stubGlobal('window', {
  localStorage: localStore,
  sessionStorage: memory(),
  location: { host: 'localhost', origin: 'http://localhost' },
  setTimeout,
  clearTimeout,
  addEventListener: () => {},
  removeEventListener: () => {},
  matchMedia: () => ({ matches: false }),
});

const { createEngine } = await import('./cloud');
const { createDefaultData } = await import('./storage');
const { addTransaction, deleteTransaction } = await import('./transactions');

const wait = (ms = 400) => new Promise((r) => setTimeout(r, ms));
const spend = (data: AppData, id: string, amount = 10_000) =>
  addTransaction(data, { type: 'expense', amount, date: '2026-12-02', categoryId: 'food', sourceId: 'cash', note: '' }, id);

const PASSWORD = 'mat-khau-du-lieu';

/** A phone running the app; it creates or enters the data password when asked. */
function device(start: AppData, password = PASSWORD) {
  const d = {
    data: start,
    loaded: start,
    status: '',
    unlockError: null as unknown,
    conflict: null as unknown,
    engine: null as unknown as ReturnType<typeof createEngine>,
    change(next: AppData) {
      d.data = next;
      d.engine.push(next);
    },
  };
  d.engine = createEngine({
    getLocal: () => d.data,
    getLoaded: () => d.loaded,
    setLocal: (next) => (d.data = next),
    onUser: () => {},
    onStatus: (s) => {
      d.status = s;
      if (s === 'setup') void d.engine.setupDataPassword(password);
      if (s === 'locked') d.engine.unlock(password).catch((e: unknown) => (d.unlockError = e));
    },
    onConflict: (c) => (d.conflict = c),
  });
  return d;
}

const ids = (data: AppData) => data.transactions.map((t) => t.id);

beforeEach(() => {
  fake.store.clear();
  fake.listeners.clear();
  fake.caches.clear();
  fake.state.phone = 'A';
  fake.state.reads = 0;
  localStore.clear();
  fake.setUser({ uid: 'u1', emailVerified: true });
});

describe('deleteAccount', () => {
  it('removes everything in the cloud, then the account', async () => {
    const a = device(spend(spend(createDefaultData(), 'a1'), 'a2'));
    await wait();
    expect(fake.store.size).toBe(4); // settings, key record, two transactions
    await a.engine.deleteAccount();
    expect(fake.store.size).toBe(0);
    expect(fake.deleted).toContain('u1');
    expect(ids(a.data)).toEqual(['a1', 'a2']); // kept on the device
  });

  it('asks to sign in again when the sign-in is not recent', async () => {
    fake.setUser({ uid: 'u3', emailVerified: true, metadata: { lastSignInTime: new Date(Date.now() - 3_600_000).toUTCString() } });
    const a = device(spend(createDefaultData(), 'a1'));
    await wait();
    await expect(a.engine.deleteAccount()).rejects.toMatchObject({ code: 'auth/requires-recent-login' });
    expect(fake.store.has('users/u3/transactions/a1')).toBe(true);
  });
});

describe('cloud sync engine', () => {
  it('uploads a device’s data, brings it to a new device, and keeps both in step', async () => {
    const a = device(spend(createDefaultData(), 'a1'));
    await wait();
    expect(fake.store.has('users/u1/meta/data')).toBe(true);
    expect(fake.store.has('users/u1/transactions/a1')).toBe(true);
    expect(a.status).toBe('synced');
    // The server holds only ciphertext.
    const stored = JSON.stringify([...fake.store.values()]);
    expect(stored).not.toContain('food');
    expect(stored).not.toContain('"amount"');
    expect(stored).not.toContain('Tiền mặt');
    expect(fake.store.get('users/u1/transactions/a1')).toEqual({ id: 'a1', order: 0, enc: expect.any(String), updatedAt: expect.anything() });

    localStore.clear(); // another phone
    fake.state.phone = 'B';
    const b = device(createDefaultData());
    await wait();
    expect(ids(b.data)).toEqual(['a1']);

    a.change(spend(a.data, 'a2'));
    await wait();
    expect(ids(b.data)).toEqual(['a1', 'a2']);

    b.change(deleteTransaction(b.data, 'a1'));
    b.change({ ...b.data, settings: { ...b.data.settings, periodStartDay: 5 } });
    await wait();
    expect(ids(a.data)).toEqual(['a2']);
    expect(a.data.settings.periodStartDay).toBe(5);
    // A deletion leaves a tombstone so devices reading only changes still see it.
    expect(fake.store.get('users/u1/transactions/a1')).toMatchObject({ deleted: true });
  });

  it('asks which copy to keep when both sides have data, and keeps a copy of the device’s', async () => {
    device(spend(createDefaultData(), 'cloud1'));
    await wait();
    localStore.clear();
    fake.state.phone = 'C';
    const c = device(spend(createDefaultData(), 'mine'));
    await wait();
    expect(c.conflict).toEqual({ cloudTransactions: 1, deviceTransactions: 1 });
    expect(fake.store.has('users/u1/transactions/mine')).toBe(false);
    c.engine.resolveConflict('cloud');
    await wait();
    expect(ids(c.data)).toEqual(['cloud1']);
    expect(localStore.keys().some((k) => k.startsWith('expense-app:data:before-cloud-'))).toBe(true);
  });

  it('can replace the cloud copy with this device’s', async () => {
    device(spend(createDefaultData(), 'cloud1'));
    await wait();
    localStore.clear();
    fake.state.phone = 'C';
    const c = device(spend(createDefaultData(), 'mine'));
    await wait();
    c.engine.resolveConflict('device');
    await wait();
    expect(fake.store.get('users/u1/transactions/cloud1')).toMatchObject({ deleted: true });
    expect(fake.store.has('users/u1/transactions/mine')).toBe(true);
    expect(ids(c.data)).toEqual(['mine']);
  });

  it('keeps changes made on a known device before sync started, plus what others changed', async () => {
    const a = device(spend(createDefaultData(), 'a1'));
    await wait();
    const reopened = a.data;
    // Meanwhile another device added a2 (straight into the cloud).
    fake.state.clock += 10 * 60 * 1000;
    fake.store.set('users/u1/transactions/a2', {
      ...spend(createDefaultData(), 'a2').transactions[0],
      order: 5,
      updatedAt: { __ts: fake.state.clock },
    });
    // This device reopens and records a fee before sign-in finishes.
    const again = device(reopened);
    again.data = spend(reopened, 'fee');
    await wait();
    expect(ids(again.data).sort()).toEqual(['a1', 'a2', 'fee']);
    expect(fake.store.has('users/u1/transactions/fee')).toBe(true);
  });

  it('does not sync before the email is verified', async () => {
    fake.setUser({ uid: 'u2', emailVerified: false });
    const d = device(spend(createDefaultData(), 'x'));
    await wait();
    expect(d.status).toBe('unverified');
    expect(fake.store.size).toBe(0);
  });

  it('reads only what changed when the app opens again', async () => {
    let start = createDefaultData();
    for (let i = 0; i < 30; i++) start = spend(start, `t${i}`);
    const a = device(start);
    await wait();
    // Another phone changes one transaction while this one is closed.
    fake.state.phone = 'B';
    localStore.setItem('expense-app:cloud-uid', 'u1');
    const b = device(start);
    await wait();
    b.change(spend(b.data, 'from-b'));
    await wait();

    fake.state.phone = 'A';
    fake.state.reads = 0;
    const reopened = device(a.data);
    await wait();
    expect(ids(reopened.data)).toContain('from-b');
    expect(ids(reopened.data)).toHaveLength(31);
    // Key record, settings and the changed transaction (catch-up and listener), not all 31.
    expect(fake.state.reads).toBeLessThan(7);
  });

  it('encrypts data saved before encryption existed', async () => {
    fake.store.set('users/u1/meta/data', { settings: createDefaultData().settings });
    fake.store.set('users/u1/transactions/old', { ...spend(createDefaultData(), 'old').transactions[0], order: 0 });
    localStore.setItem('expense-app:cloud-uid', 'u1');
    const d = device(createDefaultData());
    await wait();
    expect(ids(d.data)).toEqual(['old']);
    expect(fake.store.get('users/u1/transactions/old')).toEqual({ id: 'old', order: 0, enc: expect.any(String), updatedAt: expect.anything() });
    expect(typeof fake.store.get('users/u1/meta/data')?.settings).toBe('string');
  });

  it('opens on a new phone only with the right data password', async () => {
    device(spend(createDefaultData(), 'a1'));
    await wait();
    localStore.clear();
    fake.state.phone = 'B';
    const wrong = device(createDefaultData(), 'sai mat khau');
    await wait();
    expect(wrong.status).toBe('locked');
    expect(wrong.unlockError).toMatchObject({ message: 'Sai mật khẩu dữ liệu.' });
    expect(ids(wrong.data)).toEqual([]);
    await wrong.engine.unlock(PASSWORD);
    await wait();
    expect(ids(wrong.data)).toEqual(['a1']);
  });

  it('reopens the data with the recovery code and a new password', async () => {
    const a = device(spend(createDefaultData(), 'a1'));
    await wait();
    const code = (await a.engine.createRecoveryCode(PASSWORD))!;
    expect(a.engine.hasRecoveryCode()).toBe(true);

    localStore.clear();
    fake.state.phone = 'B';
    const b = device(createDefaultData(), 'forgotten');
    await wait();
    expect(b.status).toBe('locked');
    await b.engine.recoverWithCode(code, 'New pass 1!');
    await wait();
    expect(ids(b.data)).toEqual(['a1']);

    localStore.clear();
    fake.state.phone = 'C';
    const c = device(createDefaultData(), 'New pass 1!');
    await wait();
    expect(ids(c.data)).toEqual(['a1']);
  });
});
