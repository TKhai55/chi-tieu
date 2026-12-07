/**
 * End-to-end encryption of what goes to the cloud. A random data key (AES-GCM 256) encrypts
 * every transaction and setting; the data key itself is stored in the cloud only wrapped with a
 * key derived from the user's data password (PBKDF2-SHA256). The server, and whoever runs the
 * Firebase project, sees only ciphertext. Changing the password re-wraps the data key; data is
 * not re-encrypted.
 */

/** What the cloud keeps about the key (users/{uid}/meta/vault). */
export interface VaultDoc {
  v: 1;
  /** Random id of the data key, so a device notices when the key was replaced elsewhere. */
  id: string;
  salt: string;
  iterations: number;
  /** IV + data key encrypted with the password key, base64url. */
  wrapped: string;
  /** The same data key wrapped with the recovery code (for a forgotten password). */
  recovery?: { salt: string; iterations: number; wrapped: string };
}

/** The recovery code is random (~99 bits), so fewer rounds are enough. */
export const RECOVERY_ITERATIONS = 100_000;
/** No 0/O, 1/I/L: easy to copy by hand. */
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const RECOVERY_LENGTH = 20;

export class WrongRecoveryCodeError extends Error {
  constructor() {
    super('Sai mã khôi phục.');
  }
}

/** A new random code, shown as ABCD-EFGH-JKMN-PQRS-TUVW. */
export function newRecoveryCode(): string {
  const chars: string[] = [];
  while (chars.length < RECOVERY_LENGTH) {
    // Rejection sampling keeps every character equally likely.
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      if (b < 248 && chars.length < RECOVERY_LENGTH) chars.push(RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]);
    }
  }
  return chars.join('').replace(/(.{4})(?=.)/g, '$1-');
}

/** Typed codes: case, spaces and dashes do not matter. */
export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export const VAULT_ITERATIONS = 600_000;
export const MIN_PASSWORD_LENGTH = 8;

/**
 * What a data password needs. It must resist guessing offline (whoever holds the wrapped key can
 * try passwords without limit), so length and every kind of character are required.
 */
export function passwordChecks(password: string): { label: string; ok: boolean }[] {
  return [
    { label: `Ít nhất ${MIN_PASSWORD_LENGTH} ký tự`, ok: password.length >= MIN_PASSWORD_LENGTH },
    { label: 'Có chữ thường (a–z)', ok: /[a-z]/.test(password) },
    { label: 'Có chữ hoa (A–Z)', ok: /[A-Z]/.test(password) },
    { label: 'Có số', ok: /[0-9]/.test(password) },
    { label: 'Có ký tự đặc biệt (!@#-… hoặc dấu cách)', ok: /[^a-zA-Z0-9]/.test(password.replace(/[^\x20-\x7e]/g, '')) },
    // Accented letters can be typed as different characters on different keyboards, so the
    // same password could fail on another phone.
    { label: 'Không dùng chữ có dấu', ok: /^[\x20-\x7e]*$/.test(password) },
  ];
}

export function isStrongPassword(password: string): boolean {
  return passwordChecks(password).every((c) => c.ok);
}

export class WrongPasswordError extends Error {
  constructor() {
    super('Sai mật khẩu dữ liệu.');
  }
}

export function toBase64url(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encryptBytes(key: CryptoKey, plain: Uint8Array<ArrayBuffer>): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(iv.length + sealed.length);
  out.set(iv);
  out.set(sealed, iv.length);
  return toBase64url(out);
}

async function decryptBytes(key: CryptoKey, text: string): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = fromBase64url(text);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12)));
}

/** The data key as kept on the device: usable, never exportable. */
function importDataKey(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function wrap(raw: Uint8Array<ArrayBuffer>, id: string, password: string, iterations: number): Promise<VaultDoc> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const wrapped = await encryptBytes(await passwordKey(password, salt, iterations), raw);
  return { v: 1, id, salt: toBase64url(salt), iterations, wrapped };
}

async function wrapRecovery(raw: Uint8Array<ArrayBuffer>, code: string): Promise<NonNullable<VaultDoc['recovery']>> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await passwordKey(normalizeRecoveryCode(code), salt, RECOVERY_ITERATIONS);
  return { salt: toBase64url(salt), iterations: RECOVERY_ITERATIONS, wrapped: await encryptBytes(key, raw) };
}

async function unwrap(doc: VaultDoc, password: string): Promise<Uint8Array<ArrayBuffer>> {
  const key = await passwordKey(password, fromBase64url(doc.salt), doc.iterations);
  try {
    return await decryptBytes(key, doc.wrapped);
  } catch {
    throw new WrongPasswordError();
  }
}

/** A new data key, wrapped with `password` and with a new recovery code (shown once). */
export async function createVault(
  password: string,
  iterations = VAULT_ITERATIONS,
): Promise<{ doc: VaultDoc; key: CryptoKey; recoveryCode: string }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const id = toBase64url(crypto.getRandomValues(new Uint8Array(9)));
  const recoveryCode = newRecoveryCode();
  const doc = { ...(await wrap(raw, id, password, iterations)), recovery: await wrapRecovery(raw, recoveryCode) };
  return { doc, key: await importDataKey(raw), recoveryCode };
}

/** A new recovery code for an existing vault (the old one stops working). */
export async function addRecovery(doc: VaultDoc, password: string): Promise<{ doc: VaultDoc; recoveryCode: string }> {
  const raw = await unwrap(doc, password);
  const recoveryCode = newRecoveryCode();
  return { doc: { ...doc, recovery: await wrapRecovery(raw, recoveryCode) }, recoveryCode };
}

/** Forgot the password: the recovery code opens the data key, which gets a new password. */
export async function recoverVault(
  doc: VaultDoc,
  code: string,
  newPassword: string,
): Promise<{ doc: VaultDoc; key: CryptoKey }> {
  if (!doc.recovery) throw new WrongRecoveryCodeError();
  const key = await passwordKey(normalizeRecoveryCode(code), fromBase64url(doc.recovery.salt), doc.recovery.iterations);
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = await decryptBytes(key, doc.recovery.wrapped);
  } catch {
    throw new WrongRecoveryCodeError();
  }
  const next = { ...(await wrap(raw, doc.id, newPassword, doc.iterations)), recovery: doc.recovery };
  return { doc: next, key: await importDataKey(raw) };
}

/** The data key, if `password` is right (WrongPasswordError otherwise). */
export async function openVault(doc: VaultDoc, password: string): Promise<CryptoKey> {
  return importDataKey(await unwrap(doc, password));
}

/** The same data key wrapped with a new password. */
export async function rewrapVault(doc: VaultDoc, oldPassword: string, newPassword: string): Promise<VaultDoc> {
  const next = await wrap(await unwrap(doc, oldPassword), doc.id, newPassword, doc.iterations);
  return doc.recovery ? { ...next, recovery: doc.recovery } : next;
}

/** Any JSON value, encrypted to a short string. */
export async function seal(key: CryptoKey, value: unknown): Promise<string> {
  return encryptBytes(key, new TextEncoder().encode(JSON.stringify(value)));
}

export async function unseal<T>(key: CryptoKey, text: string): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await decryptBytes(key, text))) as T;
}
