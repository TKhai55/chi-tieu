import { todayISO } from './dates';
import { inIOSBrowser } from './device';
import { PUSH_URL, pushEnabled, VAPID_PUBLIC_KEY } from './firebaseConfig';
import { scheduledReminders } from './reminders';
import type { AppData } from './types';


/** Set on this device while notifications are on. */
const ENABLED_KEY = 'expense-app:push';
/** The hour (Vietnam time) this device wants its reminders at. */
const HOUR_KEY = 'expense-app:push-hour';
export const DEFAULT_PUSH_HOUR = 8;
export const PUSH_HOURS = Array.from({ length: 18 }, (_, i) => i + 5);

export function pushHour(): number {
  const h = Number(storage(HOUR_KEY));
  return Number.isInteger(h) && h >= 0 && h <= 23 && storage(HOUR_KEY) !== null ? h : DEFAULT_PUSH_HOUR;
}

export function setPushHour(hour: number): void {
  storage(HOUR_KEY, String(hour));
}

/** Last schedule sent, so unchanged data does not write to the Worker again. */
const SENT_KEY = 'expense-app:push-sent';

export type PushState = 'unsupported' | 'needs-install' | 'needs-login' | 'denied' | 'off' | 'on';

/** Asks the signed-in account for a fresh ID token (the Worker only accepts signed-in users). */
export type TokenSource = () => Promise<string | null>;

// ---------- Reminder texts are encrypted with a key that never leaves this device ----------
// Kept in IndexedDB (not extractable), where the service worker finds it too (public/sw.js).
const KEY_DB = 'expense-app-push';
const KEY_STORE = 'keys';
const KEY_ID = 'reminders';

function keyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(KEY_DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(KEY_STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function reminderKey(): Promise<CryptoKey> {
  const db = await keyDb();
  const read = (): Promise<CryptoKey | undefined> =>
    new Promise((resolve, reject) => {
      const req = db.transaction(KEY_STORE).objectStore(KEY_STORE).get(KEY_ID);
      req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
      req.onerror = () => reject(req.error);
    });
  const existing = await read();
  if (existing) return existing;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE, 'readwrite');
    tx.objectStore(KEY_STORE).put(key, KEY_ID);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return key;
}

function base64url(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function encryptReminder(key: CryptoKey, r: { title: string; body: string; tag: string }): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(r)));
  const out = new Uint8Array(iv.length + sealed.byteLength);
  out.set(iv);
  out.set(new Uint8Array(sealed), iv.length);
  return base64url(out);
}

function storage(key: string, value?: string | null): string | null {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private mode: notifications still work until the page closes.
  }
  return null;
}

export function pushState(signedIn: boolean): PushState {
  // iPhone only allows notifications for the app opened from the home screen.
  if (inIOSBrowser()) return 'needs-install';
  if (!pushEnabled || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return 'unsupported';
  }
  if (!signedIn) return 'needs-login';
  if (Notification.permission === 'denied') return 'denied';
  return storage(ENABLED_KEY) === '1' && Notification.permission === 'granted' ? 'on' : 'off';
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((base64url.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function subscription(create: boolean): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  if (existing || !create) return existing;
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(VAPID_PUBLIC_KEY),
  });
}

async function deviceUrl(sub: PushSubscription, action = ''): Promise<string> {
  return `${PUSH_URL}/devices/${await sha256Hex(sub.endpoint)}${action}`;
}

async function send(url: string, method: string, token: TokenSource, body?: string): Promise<Response> {
  const idToken = await token();
  if (!idToken) throw new Error('login');
  return fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body,
  });
}

/** Sends this device's upcoming reminders (encrypted) when they changed since the last send. */
export async function syncPush(data: AppData, token: TokenSource, force = false): Promise<void> {
  if (pushState(true) !== 'on') return;
  const sub = await subscription(false);
  if (!sub) return;
  const reminders = scheduledReminders(data, todayISO());
  // Compared before encrypting (each encryption differs), so unchanged data sends nothing.
  const hour = pushHour();
  const fingerprint = await sha256Hex(JSON.stringify({ endpoint: sub.endpoint, reminders, hour }));
  if (!force && storage(SENT_KEY) === fingerprint) return;
  const key = await reminderKey();
  const sealed = await Promise.all(
    reminders.map(async ({ date, title, body, tag }) => ({ date, enc: await encryptReminder(key, { title, body, tag }) })),
  );
  const response = await send(
    await deviceUrl(sub),
    'PUT',
    token,
    JSON.stringify({ subscription: { endpoint: sub.endpoint }, reminders: sealed, hour }),
  );
  if (!response.ok) throw new Error(`push sync ${response.status}`);
  storage(SENT_KEY, fingerprint);
}

/** Asks for permission, subscribes, sends the schedule and a test notification. */
export async function enablePush(data: AppData, token: TokenSource): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('permission');
  const sub = await subscription(true);
  if (!sub) throw new Error('subscribe');
  storage(ENABLED_KEY, '1');
  await syncPush(data, token, true);
  await send(await deviceUrl(sub, '/test'), 'POST', token);
}

export async function testPush(token: TokenSource): Promise<boolean> {
  const sub = await subscription(false);
  if (!sub) return false;
  return (await send(await deviceUrl(sub, '/test'), 'POST', token)).ok;
}

export async function disablePush(token: TokenSource): Promise<void> {
  storage(ENABLED_KEY, null);
  storage(SENT_KEY, null);
  const sub = await subscription(false);
  if (!sub) return;
  await send(await deviceUrl(sub), 'DELETE', token).catch(() => undefined);
  await sub.unsubscribe();
}
