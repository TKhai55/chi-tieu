import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import worker, { sendDue, sha256Hex, vapidJwt, vapidPublicKey, verifyIdToken, vnToday } from './worker.js';

function fakeKV() {
  const store = new Map();
  return {
    store,
    get: async (key) => store.get(key) ?? null,
    put: async (key, value) => void store.set(key, value),
    delete: async (key) => void store.delete(key),
    list: async ({ prefix }) => ({
      keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      list_complete: true,
    }),
  };
}

const APPLE = 'https://web.push.apple.com/QGuQyavXutnMH';
const PROJECT = 'chi-tieu-25061';
const GOOGLE_KEYS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let env;
let jwk;
let rsa;
let googleJwk;

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const json64 = (v) => b64url(new TextEncoder().encode(JSON.stringify(v)));

/** A Firebase-style ID token signed with the test's "Google" key. */
async function idToken(uid, claims = {}) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${json64({ alg: 'RS256', kid: 'k1' })}.${json64({
    aud: PROJECT,
    iss: `https://securetoken.google.com/${PROJECT}`,
    sub: uid,
    iat: now,
    exp: now + 3600,
    ...claims,
  })}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', rsa.privateKey, new TextEncoder().encode(unsigned));
  return `${unsigned}.${b64url(sig)}`;
}

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  rsa = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  googleJwk = { ...(await crypto.subtle.exportKey('jwk', rsa.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
});

/** Google's key list, and push services answering `status`. */
function network(status = 201) {
  const sent = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (url === GOOGLE_KEYS) return new Response(JSON.stringify({ keys: [googleJwk] }));
    sent.push({ url, auth: init?.headers?.Authorization });
    return new Response(null, { status });
  });
  return sent;
}

function setup() {
  env = { PUSH: fakeKV(), VAPID_PRIVATE_JWK: JSON.stringify(jwk), FIREBASE_PROJECT_ID: PROJECT, APP_ORIGIN: 'https://expense-app-62o.pages.dev' };
  network();
  return env;
}

const call = async (method, path, body, uid = 'u1') =>
  worker.fetch(
    new Request(`https://push.example${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://expense-app-62o.pages.dev',
        ...(uid ? { Authorization: `Bearer ${await idToken(uid)}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );
const rem = (date, enc = 'c2VjcmV0') => ({ date, enc });

afterEach(() => vi.restoreAllMocks());

describe('VAPID', () => {
  it('signs a JWT that verifies with the public key it advertises', async () => {
    const jwt = await vapidJwt(jwk, 'https://web.push.apple.com', Date.UTC(2026, 11, 3), 'https://expense-app-62o.pages.dev');
    const [header, claims, signature] = jwt.split('.');
    const decode = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
    expect(JSON.parse(new TextDecoder().decode(decode(claims)))).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'https://expense-app-62o.pages.dev' });
    const publicKey = await crypto.subtle.importKey('raw', decode(vapidPublicKey(jwk)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, decode(signature), new TextEncoder().encode(`${header}.${claims}`));
    expect(ok).toBe(true);
  });

  it('uses the Vietnam date', () => {
    expect(vnToday(Date.UTC(2026, 11, 3, 17, 30))).toBe('2026-12-04');
    expect(vnToday(Date.UTC(2026, 11, 3, 16, 30))).toBe('2026-12-03');
  });
});

describe('sign-in check', () => {
  it('accepts only valid tokens of this project', async () => {
    setup();
    expect(await verifyIdToken(await idToken('u1'), PROJECT)).toBe('u1');
    expect(await verifyIdToken(await idToken('u1', { aud: 'other' }), PROJECT)).toBeNull();
    expect(await verifyIdToken(await idToken('u1', { exp: 1 }), PROJECT)).toBeNull();
    const forged = (await idToken('u1')).replace(/\.[^.]+$/, '.AAAA');
    expect(await verifyIdToken(forged, PROJECT)).toBeNull();
    expect(await verifyIdToken('nope', PROJECT)).toBeNull();
  });
});

describe('devices', () => {
  it('needs a signed-in owner, a real push service and its own id', async () => {
    setup();
    const id = await sha256Hex(APPLE);
    expect((await call('PUT', `/devices/${id}`, { subscription: { endpoint: APPLE } }, null)).status).toBe(401);
    expect((await call('PUT', `/devices/${id}`, { subscription: { endpoint: 'https://evil.example/x' } })).status).toBe(400);
    expect((await call('PUT', `/devices/${'0'.repeat(64)}`, { subscription: { endpoint: APPLE } })).status).toBe(400);
    const ok = await call('PUT', `/devices/${id}`, {
      subscription: { endpoint: APPLE, keys: { p256dh: 'x', auth: 'y' } },
      reminders: [rem('2026-12-10'), { date: '2026-12-11', title: 'plain text is dropped' }, rem('bad')],
    });
    expect(await ok.json()).toEqual({ ok: true, count: 1 });
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://expense-app-62o.pages.dev');
    const stored = JSON.parse(env.PUSH.store.get(`device:${id}`));
    expect(stored).toMatchObject({ subscription: { endpoint: APPLE }, uid: 'u1', reminders: [{ date: '2026-12-10', enc: 'c2VjcmV0' }] });
    // Someone else cannot change or remove it.
    expect((await call('DELETE', `/devices/${id}`, undefined, 'u2')).status).toBe(403);
    expect((await call('DELETE', `/devices/${id}`)).status).toBe(200);
    expect(env.PUSH.store.has(`device:${id}`)).toBe(false);
  });

  it('sends at the hour the device chose', async () => {
    setup();
    const id = await sha256Hex(APPLE);
    await call('PUT', `/devices/${id}`, { subscription: { endpoint: APPLE }, reminders: [rem(vnToday())], hour: 20 });
    network();
    expect(await sendDue(env, vnToday(), 8)).toMatchObject({ sent: 0 });
    expect(await sendDue(env, vnToday(), 20)).toMatchObject({ sent: 1 });
  });

  it('keeps at most five devices per account', async () => {
    setup();
    for (let i = 0; i < 6; i++) {
      const endpoint = `${APPLE}${i}`;
      await call('PUT', `/devices/${await sha256Hex(endpoint)}`, { subscription: { endpoint } });
    }
    const devices = [...env.PUSH.store.keys()].filter((k) => k.startsWith('device:'));
    expect(devices).toHaveLength(5);
    expect(devices).not.toContain(`device:${await sha256Hex(`${APPLE}0`)}`);
  });

  it('pushes in the morning to devices with something due, and serves the encrypted texts', async () => {
    setup();
    const id = await sha256Hex(APPLE);
    const today = vnToday();
    await call('PUT', `/devices/${id}`, { subscription: { endpoint: APPLE }, reminders: [rem(today, 'Y2FyZA'), rem('2099-01-01')] });
    const sent = network();
    expect(await sendDue(env, today, 8)).toEqual({ sent: 1, removed: 0, failed: 0 });
    // Another hour: nothing for this device (it kept the default 8:00).
    expect(await sendDue(env, today, 20)).toEqual({ sent: 0, removed: 0, failed: 0 });
    expect(sent[0].url).toBe(APPLE);
    expect(sent[0].auth).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
    expect(await sendDue(env, '2026-01-01', 8)).toEqual({ sent: 0, removed: 0, failed: 0 });
    const due = await (await call('GET', `/devices/${id}/due`, undefined, null)).json();
    expect(due.messages).toEqual([{ enc: 'Y2FyZA' }]);
  });

  it('forgets devices whose subscription is gone, and sends a test on request', async () => {
    setup();
    const id = await sha256Hex(APPLE);
    await call('PUT', `/devices/${id}`, { subscription: { endpoint: APPLE }, reminders: [rem(vnToday())] });
    expect((await call('POST', `/devices/${id}/test`)).status).toBe(200);
    const due = await (await call('GET', `/devices/${id}/due`, undefined, null)).json();
    expect(due.messages[0].tag).toBe('test');
    network(410);
    expect(await sendDue(env, vnToday(), 8)).toEqual({ sent: 0, removed: 1, failed: 0 });
    expect(env.PUSH.store.has(`device:${id}`)).toBe(false);
  });
});
