/**
 * Firebase sign-in and sync. Loaded on demand (dynamic import) so the app stays light for
 * people who never sign in. The device keeps working from localStorage; this module mirrors
 * every change to Firestore and brings in changes made on other devices.
 */
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  linkWithCredential,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromCache,
  getDocsFromServer,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import {
  APP_CHECK_SITE_KEY,
  CLOUD_AUTH_KEY,
  CLOUD_REDIRECT_KEY,
  CLOUD_UID_KEY,
  firebaseConfig,
  PROXIED_HOST,
} from './firebaseConfig';
import {
  applyDiff,
  diffData,
  fromCloud,
  fullDiff,
  isEmptyDiff,
  isPristine,
  sameData,
  withoutUndefined,
  type CloudTransaction,
  type DataDiff,
  type MetaFields,
} from './syncModel';
import { forgetKey, loadKey, saveKey } from './keyStore';
import type { AppData, Transaction } from './types';
import {
  addRecovery,
  createVault,
  openVault,
  recoverVault,
  rewrapVault,
  seal,
  unseal,
  VAULT_ITERATIONS,
  type VaultDoc,
} from './vault';

export interface CloudUser {
  uid: string;
  email: string;
  name: string;
  verified: boolean;
  /** Can sign in with email + password (Google-only accounts can add one). */
  hasPassword: boolean;
  hasGoogle: boolean;
}

/** locked: this device needs the data password; setup: the account has none yet. */
export type SyncStatus =
  | 'idle'
  | 'loading'
  | 'synced'
  | 'pending'
  | 'offline'
  | 'error'
  | 'unverified'
  | 'locked'
  | 'setup';

export interface Conflict {
  cloudTransactions: number;
  deviceTransactions: number;
}

export interface EngineCallbacks {
  getLocal: () => AppData;
  /** Data as loaded when the app opened: changes since then are this session's. */
  getLoaded: () => AppData;
  setLocal: (data: AppData) => void;
  onUser: (user: CloudUser | null) => void;
  onStatus: (status: SyncStatus, error?: string) => void;
  onConflict: (conflict: Conflict | null) => void;
}

const BATCH_LIMIT = 450;
/** Firebase asks to sign in again for account deletion after about 5 minutes. */
const RECENT_SIGN_IN_MS = 4 * 60 * 1000;
const APPLY_DELAY_MS = 250;
/**
 * Reads cost quota (Spark: 50k a day), so transactions are not read in full on every open.
 * Each document carries the server time it last changed ("updatedAt"); a deletion leaves a
 * small tombstone. On open the device starts from its own Firestore cache and asks the server
 * only for documents changed since the newest one it has (minus a safety margin), and once a
 * week it reads everything again to heal anything missed.
 */
const FULL_SYNC_MS = 7 * 24 * 60 * 60 * 1000;
const CURSOR_MARGIN_MS = 5 * 60 * 1000;
const FULL_SYNC_KEY = 'expense-app:cloud-full:';

type Tombstone = { id: string; deleted: true };
type StoredTx = (CloudTransaction | Tombstone) & { updatedAt?: Timestamp | null };
/** A transaction as stored: id and order in the clear, everything else in `enc`. */
type RawTx = StoredTx | { id: string; order: number; enc: string; updatedAt?: Timestamp | null };

function isTombstone(d: CloudTransaction | Tombstone): d is Tombstone {
  return (d as Tombstone).deleted === true;
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Vietnamese message for a Firebase error; empty when it needs none (user closed the popup). */
export function errorMessage(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/redirect-cancelled-by-user':
      return '';
    case 'auth/invalid-email':
      return 'Email không hợp lệ.';
    case 'auth/missing-password':
    case 'auth/weak-password':
      return 'Mật khẩu cần ít nhất 6 ký tự.';
    case 'auth/email-already-in-use':
      return 'Email này đã có tài khoản. Hãy bấm "Đăng nhập".';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Sai email hoặc mật khẩu.';
    case 'auth/too-many-requests':
      return 'Thử quá nhiều lần. Đợi một lúc rồi thử lại.';
    case 'auth/network-request-failed':
      return 'Không có mạng. Kiểm tra kết nối rồi thử lại.';
    case 'auth/requires-recent-login':
      return 'Vì an toàn, cần đăng nhập lại trước khi làm việc này: đăng xuất, đăng nhập lại rồi thử ngay.';
    case 'auth/account-exists-with-different-credential':
      return 'Email này đã đăng ký bằng cách khác. Hãy đăng nhập bằng cách đó.';
    case 'auth/unauthorized-domain':
      return 'Tên miền này chưa được cho phép đăng nhập (Firebase → Authentication → Authorized domains).';
    case 'permission-denied':
      return 'Không có quyền lưu lên mây. Email đã được xác minh chưa?';
    default:
      return (error as { message?: string })?.message ?? 'Có lỗi xảy ra.';
  }
}

function toUser(user: User): CloudUser {
  const providers = user.providerData.map((p) => p.providerId);
  return {
    uid: user.uid,
    email: user.email ?? '',
    name: user.displayName ?? '',
    verified: user.emailVerified,
    hasPassword: providers.includes('password'),
    hasGoogle: providers.includes('google.com'),
  };
}

/** Home-screen apps and phones: popups are unreliable, go through a full-page redirect. */
function preferRedirect(): boolean {
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}

function openFirestore(app: ReturnType<typeof initializeApp>): Firestore {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      ignoreUndefinedProperties: true,
    });
  } catch {
    // No IndexedDB (e.g. private browsing): still works, without offline queue across restarts.
    return initializeFirestore(app, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });
  }
}

export function createEngine(cb: EngineCallbacks) {
  const authDomain = window.location.host === PROXIED_HOST ? PROXIED_HOST : firebaseConfig.authDomain;
  const app = initializeApp({ ...firebaseConfig, authDomain });
  if (APP_CHECK_SITE_KEY && window.location.host === PROXIED_HOST) {
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY),
      // Fetch tokens only when a request needs one: an idle open app does not use up the
      // free reCAPTCHA assessments (10k a month) every hour.
      isTokenAutoRefreshEnabled: false,
    });
  }
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  auth.languageCode = 'vi';
  const db = openFirestore(app);

  let uid: string | null = null;
  let syncing = false;
  /** What the cloud holds, as far as this device knows. */
  let base: AppData | null = null;
  let orders = new Map<string, number>();
  let inflight = 0;
  let unsubscribers: (() => void)[] = [];
  let pendingCloud: { data: AppData; orders: Map<string, number>; ids: string[] } | null = null;
  // Latest snapshots.
  let latestMeta: MetaFields | null = null;
  let latestTx: CloudTransaction[] | null = null;
  /** Every transaction document known (tombstones included), and the newest change time seen. */
  let cloudDocs = new Map<string, CloudTransaction | Tombstone>();
  let cursor = 0;
  /** The account's data key (end-to-end encryption) and the cloud's record of it. */
  let dataKey: CryptoKey | null = null;
  let vaultDoc: VaultDoc | null = null;
  let waitingForPassword = false;
  /** Something unencrypted (from before encryption) was read: everything is rewritten sealed. */
  let legacySeen = false;
  let decodeQueue: Promise<unknown> = Promise.resolve();
  let metaPending = false;
  let txPending = false;
  let fromCache = false;
  let applyTimer: number | undefined;
  let lastError = '';

  const metaRef = (id: string) => doc(db, 'users', id, 'meta', 'data');
  const vaultRef = (id: string) => doc(db, 'users', id, 'meta', 'vault');
  const txCollection = (id: string) => collection(db, 'users', id, 'transactions');
  const changedSince = (id: string, ms: number) =>
    query(txCollection(id), where('updatedAt', '>', Timestamp.fromMillis(Math.max(ms - CURSOR_MARGIN_MS, 0))));

  /** Takes in transaction documents read from the cache, the server or a listener. */
  function absorb(docs: StoredTx[]) {
    for (const { updatedAt, ...rest } of docs) {
      const ms = updatedAt?.toMillis?.() ?? 0;
      if (ms > cursor) cursor = ms;
      cloudDocs.set(rest.id, rest);
    }
  }

  /** Opens what the server holds; plain documents (from before encryption) pass through. */
  async function decodeTx(raw: RawTx): Promise<StoredTx> {
    if ('enc' in raw && typeof raw.enc === 'string') {
      const t = await unseal<Transaction>(dataKey!, raw.enc);
      return { ...t, id: raw.id, order: raw.order, updatedAt: raw.updatedAt };
    }
    if (!isTombstone(raw as StoredTx)) legacySeen = true;
    return raw as StoredTx;
  }

  function decodeTxs(raws: RawTx[]): Promise<StoredTx[]> {
    return Promise.all(raws.map(decodeTx));
  }

  async function decodeMeta(raw: Record<string, unknown>): Promise<MetaFields> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'string') out[k] = await unseal(dataKey!, v);
      else {
        legacySeen = true;
        out[k] = v;
      }
    }
    return out as MetaFields;
  }

  /** Data that will not open: the key changed elsewhere (new password after a reset). */
  function keyFailed() {
    const id = uid;
    stop();
    dataKey = null;
    if (!id) return;
    // Read the key record again: the next unlock needs the current one.
    void forgetKey(id).then(() => prepare(id));
  }

  function cloudTransactions(): CloudTransaction[] {
    return [...cloudDocs.values()].filter((d): d is CloudTransaction => !isTombstone(d));
  }

  function reportStatus() {
    if (!syncing) return;
    if (lastError) cb.onStatus('error', lastError);
    else if (inflight > 0 || metaPending || txPending) cb.onStatus(navigator.onLine === false ? 'offline' : 'pending');
    else cb.onStatus(fromCache || navigator.onLine === false ? 'offline' : 'synced');
  }

  function commit(diff: DataDiff) {
    if (!uid || !dataKey || isEmptyDiff(diff)) return;
    const owner = uid;
    const key = dataKey;
    // Known at once, so a listener that has not caught up yet cannot undo them.
    for (const t of diff.upserts) cloudDocs.set(t.id, t);
    for (const id of diff.removes) cloudDocs.set(id, { id, deleted: true });
    if (diff.upserts.length > 0 || diff.removes.length > 0) latestTx = cloudTransactions();
    inflight += 1;
    reportStatus();
    void (async () => {
      type Op = (batch: ReturnType<typeof writeBatch>) => void;
      const ops: Op[] = [];
      const metaKeys = Object.keys(diff.meta);
      if (metaKeys.length > 0) {
        const sealed: Record<string, string> = {};
        for (const k of metaKeys) sealed[k] = await seal(key, (diff.meta as Record<string, unknown>)[k] ?? null);
        ops.push((b) => b.set(metaRef(owner), sealed, { mergeFields: metaKeys }));
      }
      for (const { order, ...t } of diff.upserts) {
        const enc = await seal(key, withoutUndefined(t));
        ops.push((b) => b.set(doc(txCollection(owner), t.id), { id: t.id, order, enc, updatedAt: serverTimestamp() }));
      }
      for (const id of diff.removes) {
        ops.push((b) => b.set(doc(txCollection(owner), id), { id, deleted: true, updatedAt: serverTimestamp() }));
      }
      const commits: Promise<void>[] = [];
      for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        ops.slice(i, i + BATCH_LIMIT).forEach((op) => op(batch));
        commits.push(batch.commit());
      }
      await Promise.all(commits);
      lastError = '';
    })()
      .catch((error) => {
        lastError = errorMessage(error);
      })
      .finally(() => {
        inflight -= 1;
        scheduleApply();
      });
  }

  /** Sends this device's changes (called after every local change). */
  function push(data: AppData) {
    if (!syncing || !base) return;
    const { diff, orders: next } = diffData(base, data, orders);
    if (isEmptyDiff(diff)) return;
    base = data;
    orders = next;
    commit(diff);
  }

  function scheduleApply() {
    reportStatus();
    window.clearTimeout(applyTimer);
    applyTimer = window.setTimeout(applyRemote, APPLY_DELAY_MS);
  }

  /** Brings in what other devices changed, once our own writes have reached the server. */
  function applyRemote() {
    if (!syncing || !base || !latestMeta || !latestTx) return;
    if (inflight > 0 || metaPending || txPending) return;
    const local = cb.getLocal();
    if (!sameData(local, base)) {
      push(local);
      return;
    }
    const cloud = fromCloud(latestMeta, latestTx);
    orders = cloud.orders;
    if (sameData(cloud.data, base)) return;
    base = cloud.data;
    cb.setLocal(cloud.data);
  }

  function listen(id: string) {
    unsubscribers.push(
      onSnapshot(
        metaRef(id),
        { includeMetadataChanges: true },
        (snap) => {
          const raw = (snap.data() as Record<string, unknown> | undefined) ?? {};
          const pending = snap.metadata.hasPendingWrites;
          const cached = snap.metadata.fromCache;
          decodeQueue = decodeQueue
            .then(async () => {
              latestMeta = await decodeMeta(raw);
              metaPending = pending;
              fromCache = cached;
              scheduleApply();
            })
            .catch(keyFailed);
        },
        (error) => {
          lastError = errorMessage(error);
          reportStatus();
        },
      ),
      // Only documents changed since this device caught up: a few reads, not the whole list.
      onSnapshot(
        changedSince(id, cursor),
        { includeMetadataChanges: true },
        (snap) => {
          const raws = snap.docs.map((d) => d.data() as RawTx);
          const pending = snap.metadata.hasPendingWrites;
          const cached = snap.metadata.fromCache;
          decodeQueue = decodeQueue
            .then(async () => {
              absorb(await decodeTxs(raws));
              latestTx = cloudTransactions();
              txPending = pending;
              fromCache = cached;
              scheduleApply();
            })
            .catch(keyFailed);
        },
        (error) => {
          lastError = errorMessage(error);
          reportStatus();
        },
      ),
    );
    const onNetwork = () => reportStatus();
    window.addEventListener('online', onNetwork);
    window.addEventListener('offline', onNetwork);
    unsubscribers.push(() => {
      window.removeEventListener('online', onNetwork);
      window.removeEventListener('offline', onNetwork);
    });
  }

  /** Starts mirroring: `cloudBase` is what the cloud holds, `current` what this device shows. */
  function begin(id: string, cloudBase: AppData, cloudOrders: Map<string, number>, current: AppData) {
    base = cloudBase;
    orders = cloudOrders;
    syncing = true;
    storage()?.setItem(CLOUD_UID_KEY, id);
    listen(id);
    push(current);
    if (legacySeen) {
      // Written before encryption: rewrite everything sealed (plain copies are replaced).
      legacySeen = false;
      const all = fullDiff(base!);
      orders = all.orders;
      commit(all.diff);
    }
    reportStatus();
  }

  /** Uploads everything from this device, removing cloud records it doesn't have. */
  function replaceCloud(id: string, data: AppData, cloudIds: string[]) {
    const { diff, orders: next } = fullDiff(data, cloudIds);
    commit(diff);
    begin(id, data, next, data);
  }

  async function startSync(id: string) {
    stop();
    uid = id;
    lastError = '';
    cb.onStatus('loading');
    let metaSnap;
    try {
      metaSnap = await getDocFromServer(metaRef(id));
    } catch {
      try {
        // Offline: what this device cached last time.
        metaSnap = await getDoc(metaRef(id));
      } catch (error) {
        cb.onStatus('error', errorMessage(error));
        return;
      }
    }
    let meta: MetaFields;
    try {
      await loadTransactions(id);
      meta = await decodeMeta((metaSnap.data() as Record<string, unknown> | undefined) ?? {});
    } catch {
      keyFailed();
      return;
    }
    if (uid !== id) return; // signed out meanwhile
    const local = cb.getLocal();
    const cloudIds = cloudTransactions().map((t) => t.id);
    if (!metaSnap.exists()) {
      replaceCloud(id, local, cloudIds);
      return;
    }
    const cloud = fromCloud(meta, cloudTransactions());
    if (sameData(cloud.data, local)) {
      begin(id, cloud.data, cloud.orders, local);
    } else if (storage()?.getItem(CLOUD_UID_KEY) === id) {
      // This device already syncs with this account: keep what changed here since the app
      // opened (e.g. automatic fees, quick-entry links), on top of the cloud copy.
      const early = diffData(cb.getLoaded(), local, cloud.orders).diff;
      const merged = applyDiff(cloud.data, early);
      cb.setLocal(merged);
      begin(id, cloud.data, cloud.orders, merged);
    } else if (isPristine(local)) {
      cb.setLocal(cloud.data);
      begin(id, cloud.data, cloud.orders, cloud.data);
    } else {
      pendingCloud = { data: cloud.data, orders: cloud.orders, ids: cloudIds };
      cb.onConflict({ cloudTransactions: cloud.data.transactions.length, deviceTransactions: local.transactions.length });
      cb.onStatus('idle');
    }
  }

  /**
   * Fills cloudDocs: from this device's cache, then only what changed on the server since, or
   * everything when the cache is empty, predates change times, or a week has passed.
   * Throws when the data will not open with this device's key.
   */
  async function loadTransactions(id: string) {
    cloudDocs = new Map();
    cursor = 0;
    let cached: RawTx[] = [];
    try {
      cached = (await getDocsFromCache(txCollection(id))).docs.map((d) => d.data() as RawTx);
    } catch {
      // No cache (private mode, cleared): read everything below.
    }
    absorb(await decodeTxs(cached));
    const lastFull = Number(storage()?.getItem(FULL_SYNC_KEY + id) ?? 0);
    const full = cloudDocs.size === 0 || cursor === 0 || Date.now() - lastFull > FULL_SYNC_MS;
    let fresh: RawTx[] | null = null;
    try {
      fresh = (await getDocsFromServer(full ? txCollection(id) : changedSince(id, cursor))).docs.map(
        (d) => d.data() as RawTx,
      );
    } catch {
      // Offline: the cache is all there is; the listener catches up when back online.
    }
    if (fresh) {
      if (full) {
        cloudDocs = new Map();
        cursor = 0;
        storage()?.setItem(FULL_SYNC_KEY + id, String(Date.now()));
      }
      absorb(await decodeTxs(fresh));
    }
    latestTx = cloudTransactions();
  }

  function stop() {
    unsubscribers.forEach((u) => u());
    unsubscribers = [];
    syncing = false;
    base = null;
    latestMeta = null;
    latestTx = null;
    cloudDocs = new Map();
    cursor = 0;
    legacySeen = false;
    pendingCloud = null;
    window.clearTimeout(applyTimer);
  }

  getRedirectResult(auth)
    .catch((error) => {
      const message = errorMessage(error);
      if (message) cb.onStatus('error', message);
    })
    .finally(() => {
      try {
        window.sessionStorage.removeItem(CLOUD_REDIRECT_KEY);
      } catch {
        // ignore
      }
    });

  onAuthStateChanged(auth, (user) => {
    if (!user) {
      stop();
      if (uid) void forgetKey(uid);
      uid = null;
      dataKey = null;
      vaultDoc = null;
      waitingForPassword = false;
      storage()?.removeItem(CLOUD_AUTH_KEY);
      cb.onUser(null);
      cb.onConflict(null);
      cb.onStatus('idle');
      return;
    }
    storage()?.setItem(CLOUD_AUTH_KEY, '1');
    cb.onUser(toUser(user));
    if (!user.emailVerified) {
      stop();
      cb.onStatus('unverified');
      return;
    }
    if (uid !== user.uid || (!syncing && !pendingCloud && !waitingForPassword)) void prepare(user.uid);
  });

  /** Finds this account's data key: on this device, or by asking for the data password. */
  async function prepare(id: string) {
    stop();
    uid = id;
    waitingForPassword = false;
    cb.onStatus('loading');
    let snap;
    try {
      snap = await getDocFromServer(vaultRef(id));
    } catch {
      try {
        snap = await getDoc(vaultRef(id));
      } catch (error) {
        cb.onStatus('error', errorMessage(error));
        return;
      }
    }
    if (uid !== id) return;
    vaultDoc = snap.exists() ? (snap.data() as VaultDoc) : null;
    const stored = vaultDoc ? await loadKey(id) : null;
    if (vaultDoc && stored && stored.id === vaultDoc.id) {
      dataKey = stored.key;
      void startSync(id);
      return;
    }
    waitingForPassword = true;
    cb.onStatus(vaultDoc ? 'locked' : 'setup');
  }

  async function useKey(id: string, key: CryptoKey) {
    dataKey = key;
    waitingForPassword = false;
    await saveKey(id, { id: vaultDoc!.id, key });
    void startSync(id);
  }

  /** Deletes every document of the account (transactions, settings, key record). */
  async function wipeCloud(id: string) {
    const refs = (await getDocsFromServer(txCollection(id))).docs.map((d) => d.ref);
    refs.push(metaRef(id), vaultRef(id));
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      refs.slice(i, i + BATCH_LIMIT).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }
  }

  return {
    push,

    /**
     * First data password for the account (data already in the cloud is encrypted with it).
     * Returns the recovery code, to show once.
     */
    async setupDataPassword(password: string): Promise<string | null> {
      if (!uid || vaultDoc) return null;
      const id = uid;
      const created = await createVault(password, VAULT_ITERATIONS);
      const batch = writeBatch(db);
      batch.set(vaultRef(id), created.doc);
      await batch.commit();
      vaultDoc = created.doc;
      await useKey(id, created.key);
      return created.recoveryCode;
    },

    /** Whether the account has a recovery code (older setups may not). */
    hasRecoveryCode(): boolean {
      return !!vaultDoc?.recovery;
    },

    /** A new recovery code (the old one stops working); needs the data password. */
    async createRecoveryCode(password: string): Promise<string | null> {
      if (!uid || !vaultDoc) return null;
      const next = await addRecovery(vaultDoc, password);
      const batch = writeBatch(db);
      batch.set(vaultRef(uid), next.doc);
      await batch.commit();
      vaultDoc = next.doc;
      return next.recoveryCode;
    },

    /** Forgot the data password: the recovery code opens the data and sets a new password. */
    async recoverWithCode(code: string, newPassword: string) {
      if (!uid || !vaultDoc) return;
      const id = uid;
      const recovered = await recoverVault(vaultDoc, code, newPassword);
      const batch = writeBatch(db);
      batch.set(vaultRef(id), recovered.doc);
      await batch.commit();
      vaultDoc = recovered.doc;
      await useKey(id, recovered.key);
    },

    /** Opens the data on this device (WrongPasswordError when it is not the password). */
    async unlock(password: string) {
      if (!uid || !vaultDoc) return;
      await useKey(uid, await openVault(vaultDoc, password));
    },

    async changeDataPassword(oldPassword: string, newPassword: string) {
      if (!uid || !vaultDoc) return;
      const next = await rewrapVault(vaultDoc, oldPassword, newPassword);
      const batch = writeBatch(db);
      batch.set(vaultRef(uid), next);
      await batch.commit();
      vaultDoc = next;
    },

    /**
     * Forgot the data password: the cloud copy cannot be opened, so it is deleted and this
     * device's data is uploaded again under a new password.
     */
    async resetDataPassword(newPassword: string): Promise<string | null> {
      if (!uid) return null;
      const id = uid;
      stop();
      await wipeCloud(id);
      storage()?.removeItem(FULL_SYNC_KEY + id);
      vaultDoc = null;
      const created = await createVault(newPassword, VAULT_ITERATIONS);
      const batch = writeBatch(db);
      batch.set(vaultRef(id), created.doc);
      await batch.commit();
      vaultDoc = created.doc;
      await useKey(id, created.key);
      return created.recoveryCode;
    },

    /** Proof of sign-in for the reminder Worker; null when signed out. */
    async idToken(): Promise<string | null> {
      return auth.currentUser ? auth.currentUser.getIdToken() : null;
    },

    async signInGoogle() {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      if (preferRedirect()) {
        window.sessionStorage.setItem(CLOUD_REDIRECT_KEY, '1');
        await signInWithRedirect(auth, provider);
        return;
      }
      try {
        await signInWithPopup(auth, provider);
      } catch (error) {
        if ((error as { code?: string }).code === 'auth/popup-blocked') {
          window.sessionStorage.setItem(CLOUD_REDIRECT_KEY, '1');
          await signInWithRedirect(auth, provider);
          return;
        }
        throw error;
      }
    },

    async signUp(email: string, password: string) {
      const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await sendEmailVerification(user, { url: window.location.origin });
      cb.onUser(toUser(user));
    },

    async signIn(email: string, password: string) {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    },

    async resetPassword(email: string) {
      await sendPasswordResetEmail(auth, email.trim(), { url: window.location.origin });
    },

    async resendVerification() {
      if (auth.currentUser) await sendEmailVerification(auth.currentUser, { url: window.location.origin });
    },

    /** After clicking the link in the verification email. Returns whether it is verified now. */
    async checkVerified(): Promise<boolean> {
      const user = auth.currentUser;
      if (!user) return false;
      await user.reload();
      if (!user.emailVerified) return false;
      await user.getIdToken(true); // the security rules read email_verified from the token
      cb.onUser(toUser(user));
      void startSync(user.uid);
      return true;
    },

    /** Lets a Google account also sign in with email + password (fallback on iPhone). */
    async setPassword(password: string) {
      const user = auth.currentUser;
      if (!user?.email) return;
      if (user.providerData.some((p) => p.providerId === 'password')) await updatePassword(user, password);
      else await linkWithCredential(user, EmailAuthProvider.credential(user.email, password));
      cb.onUser(toUser(user));
    },

    /**
     * Deletes everything this account has in the cloud, then the account itself. The data on
     * this device stays. Firebase only allows it shortly after signing in.
     */
    async deleteAccount() {
      const user = auth.currentUser;
      if (!user) return;
      const signedInAgo = Date.now() - Date.parse(user.metadata.lastSignInTime ?? '');
      if (!(signedInAgo < RECENT_SIGN_IN_MS)) throw { code: 'auth/requires-recent-login' };
      const id = user.uid;
      stop();
      await wipeCloud(id);
      await forgetKey(id);
      await deleteUser(user);
      uid = null;
      storage()?.removeItem(CLOUD_UID_KEY);
      storage()?.removeItem(CLOUD_AUTH_KEY);
    },

    async signOut() {
      stop();
      if (uid) await forgetKey(uid);
      uid = null;
      dataKey = null;
      storage()?.removeItem(CLOUD_UID_KEY);
      await firebaseSignOut(auth);
    },

    /** First sign-in on a device that already has data, while the cloud has data too. */
    resolveConflict(choice: 'cloud' | 'device') {
      if (!uid || !pendingCloud) return;
      const cloud = pendingCloud;
      pendingCloud = null;
      cb.onConflict(null);
      if (choice === 'cloud') {
        try {
          // Keep a copy of this device's data, just in case.
          storage()?.setItem(`expense-app:data:before-cloud-${Date.now()}`, JSON.stringify(cb.getLocal()));
        } catch {
          // Not enough space for a copy: still switch.
        }
        cb.setLocal(cloud.data);
        begin(uid, cloud.data, cloud.orders, cloud.data);
      } else {
        replaceCloud(uid, cb.getLocal(), cloud.ids);
      }
    },
  };
}

export type CloudEngine = ReturnType<typeof createEngine>;
