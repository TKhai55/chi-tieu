/**
 * Where this device keeps each account's data key: IndexedDB can hold a CryptoKey that is not
 * exportable, so the key can be used here but not read out (unlike localStorage).
 */
const DB_NAME = 'expense-app-vault';
const STORE = 'keys';

export interface StoredKey {
  /** The vault id the key belongs to (VaultDoc.id). */
  id: string;
  key: CryptoKey;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = action(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

export async function loadKey(uid: string): Promise<StoredKey | null> {
  try {
    return (await run<StoredKey | undefined>('readonly', (s) => s.get(uid))) ?? null;
  } catch {
    return null;
  }
}

export function saveKey(uid: string, stored: StoredKey): Promise<unknown> {
  return run('readwrite', (s) => s.put(stored, uid));
}

export function forgetKey(uid: string): Promise<unknown> {
  return run('readwrite', (s) => s.delete(uid)).catch(() => undefined);
}
