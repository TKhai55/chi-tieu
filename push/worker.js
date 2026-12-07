// Reminder notifications for Chi tiêu (Cloudflare Worker, no dependencies).
//
// Each device sends the reminders it has scheduled (computed by the app) with its push
// subscription. Every morning the cron finds devices with reminders for today and sends
// them an empty Web Push message (signed with VAPID); the service worker then asks
// GET /devices/:id/due for today's texts and shows them. Sending no payload avoids
// message encryption, and the device record read there was written long before, so it
// is already visible at every Cloudflare location.
//
// Storage (KV binding PUSH): device:<id> → { subscription, reminders, uid, updated }, where
// <id> is the SHA-256 of the subscription endpoint (the service worker can compute it), and
// user:<uid> → the user's device ids (at most MAX_DEVICES, oldest dropped first).
// Reminder texts arrive encrypted with a key that never leaves the device: this Worker (and
// whoever runs it) only sees their dates.
// Changing a device needs a Firebase ID token of a signed-in user of FIREBASE_PROJECT_ID.
// Secret VAPID_PRIVATE_JWK: the P-256 private key as a JWK (public x/y included).

// The app's address comes from wrangler.toml (APP_ORIGIN); local dev servers are allowed too.
const DEV_ORIGINS = ['http://localhost:5173', 'http://localhost:4173'];
// Push services of Apple, Google, Mozilla and Microsoft: nothing else is ever called.
const PUSH_HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const MAX_REMINDERS = 100;
const MAX_ENCRYPTED_LENGTH = 2000;
const MAX_DEVICES = 5;
const TEST_TTL_SECONDS = 120;
const GOOGLE_KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const KEYS_CACHE_MS = 60 * 60 * 1000;

/** Today in Vietnam (UTC+7), as YYYY-MM-DD. */
/** The hour in Vietnam (0–23): each device picks when its reminders come (default 8). */
export function vnHour(now = Date.now()) {
  return new Date(now + VN_OFFSET_MS).getUTCHours();
}

export const DEFAULT_HOUR = 8;

export function vnToday(now = Date.now()) {
  return new Date(now + VN_OFFSET_MS).toISOString().slice(0, 10);
}

function base64url(bytes) {
  let text = '';
  for (const b of new Uint8Array(bytes)) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** VAPID public key (uncompressed point, base64url) from the private JWK. */
export function vapidPublicKey(jwk) {
  const x = fromBase64url(jwk.x);
  const y = fromBase64url(jwk.y);
  const point = new Uint8Array(65);
  point[0] = 4;
  point.set(x, 1);
  point.set(y, 33);
  return base64url(point);
}

/** Signed VAPID JWT for one push service origin (RFC 8292). */
export async function vapidJwt(jwk, audience, now = Date.now(), subject = 'https://example.com') {
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const encode = (value) => base64url(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode({
    aud: audience,
    exp: Math.floor(now / 1000) + 12 * 60 * 60,
    sub: subject,
  })}`;
  // WebCrypto gives the raw r||s signature that JWS expects.
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${base64url(signature)}`;
}

/** Sends an empty push; returns the push service's HTTP status. */
async function sendPush(env, subscription) {
  const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
  const endpoint = new URL(subscription.endpoint);
  const jwt = await vapidJwt(jwk, endpoint.origin, Date.now(), env.APP_ORIGIN);
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${vapidPublicKey(jwk)}`,
      TTL: String(20 * 60 * 60),
      Urgency: 'normal',
      'Content-Length': '0',
    },
  });
  return response.status;
}

function validEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

/** Only a date and an opaque encrypted blob per reminder are kept. */
function cleanReminders(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      (r) =>
        r &&
        typeof r.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
        typeof r.enc === 'string' &&
        r.enc.length <= MAX_ENCRYPTED_LENGTH &&
        /^[\w-]+$/.test(r.enc),
    )
    .slice(0, MAX_REMINDERS)
    .map((r) => ({ date: r.date, enc: r.enc }));
}

// ---------- Firebase sign-in check (RS256 ID tokens, Google's public keys) ----------

let googleKeys = null;

async function publicKey(kid, fetchImpl = fetch) {
  if (!googleKeys || googleKeys.expires < Date.now()) {
    const response = await fetchImpl(GOOGLE_KEYS_URL);
    googleKeys = { keys: (await response.json()).keys ?? [], expires: Date.now() + KEYS_CACHE_MS };
  }
  const jwk = googleKeys.keys.find((k) => k.kid === kid);
  return jwk ? crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']) : null;
}

/** The user id in a valid Firebase ID token for this project, or null. */
export async function verifyIdToken(token, projectId, now = Date.now(), fetchImpl = fetch) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3 || !projectId) return null;
  try {
    const decode = (part) => JSON.parse(new TextDecoder().decode(fromBase64url(part)));
    const header = decode(parts[0]);
    const claims = decode(parts[1]);
    if (header.alg !== 'RS256') return null;
    const key = await publicKey(header.kid, fetchImpl);
    if (!key) return null;
    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      fromBase64url(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    const seconds = now / 1000;
    if (
      !ok ||
      claims.aud !== projectId ||
      claims.iss !== `https://securetoken.google.com/${projectId}` ||
      !claims.sub ||
      claims.exp < seconds ||
      claims.iat > seconds + 300
    ) {
      return null;
    }
    return claims.sub;
  } catch {
    return null;
  }
}

async function signedInUser(request, env) {
  const auth = request.headers.get('Authorization') ?? '';
  return auth.startsWith('Bearer ') ? verifyIdToken(auth.slice(7), env.FIREBASE_PROJECT_ID) : null;
}

/** Remembers a device for a user, dropping the oldest beyond MAX_DEVICES. */
async function rememberDevice(env, uid, id) {
  const key = `user:${uid}`;
  const ids = JSON.parse((await env.PUSH.get(key)) ?? '[]').filter((d) => d !== id);
  ids.push(id);
  while (ids.length > MAX_DEVICES) await env.PUSH.delete(`device:${ids.shift()}`);
  await env.PUSH.put(key, JSON.stringify(ids));
}

function cors(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = [env.APP_ORIGIN, ...DEV_ORIGINS];
  return {
    'Access-Control-Allow-Origin': origin && allowed.includes(origin) ? origin : env.APP_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(request, status, body, env) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(request, env) },
  });
}

async function readDevice(env, id) {
  const raw = await env.PUSH.get(`device:${id}`);
  return raw ? JSON.parse(raw) : null;
}

/** Today's reminders for a device (still encrypted), plus a test message if one was asked for. */
async function dueMessages(env, id, today) {
  const device = await readDevice(env, id);
  if (!device) return [];
  const messages = device.reminders.filter((r) => r.date === today).map(({ enc }) => ({ enc }));
  const test = await env.PUSH.get(`test:${id}`);
  if (test) messages.unshift(JSON.parse(test));
  return messages;
}

async function handle(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request, env) });
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/devices\/([0-9a-f]{64})(\/due|\/test)?$/);
  if (!match) return json(request, 404, { error: 'not found' }, env);
  const [, id, action] = match;

  if (action === '/due' && request.method === 'GET') {
    return json(request, 200, { messages: await dueMessages(env, id, vnToday()) }, env);
  }

  // Everything else changes a device: only its signed-in owner may.
  const uid = await signedInUser(request, env);
  if (!uid) return json(request, 401, { error: 'sign in required' }, env);
  const existing = await readDevice(env, id);
  // Devices saved before sign-in was required have no owner yet: the first signed-in user claims it.
  if (existing?.uid && existing.uid !== uid) return json(request, 403, { error: 'not your device' }, env);

  if (!action && request.method === 'PUT') {
    let body;
    try {
      body = await request.json();
    } catch {
      return json(request, 400, { error: 'bad json' }, env);
    }
    const endpoint = body?.subscription?.endpoint;
    if (!validEndpoint(endpoint) || (await sha256Hex(endpoint)) !== id) {
      return json(request, 400, { error: 'bad subscription' }, env);
    }
    const hour = Number.isInteger(body.hour) && body.hour >= 0 && body.hour <= 23 ? body.hour : DEFAULT_HOUR;
    const device = { subscription: { endpoint }, reminders: cleanReminders(body.reminders), hour, uid, updated: Date.now() };
    await env.PUSH.put(`device:${id}`, JSON.stringify(device));
    if (!existing?.uid) await rememberDevice(env, uid, id);
    return json(request, 200, { ok: true, count: device.reminders.length }, env);
  }
  if (!action && request.method === 'DELETE') {
    await env.PUSH.delete(`device:${id}`);
    return json(request, 200, { ok: true }, env);
  }
  if (action === '/test' && request.method === 'POST') {
    const device = existing;
    if (!device) return json(request, 404, { error: 'unknown device' }, env);
    const message = { title: 'Chi tiêu', body: 'Thông báo đã bật. Nhắc sẽ đến lúc 8h sáng những ngày có việc.', tag: 'test' };
    await env.PUSH.put(`test:${id}`, JSON.stringify(message), { expirationTtl: TEST_TTL_SECONDS });
    const status = await sendPush(env, device.subscription);
    return json(request, status < 300 ? 200 : 502, { status }, env);
  }
  return json(request, 405, { error: 'method not allowed' }, env);
}

/** Morning run: push to every device that has something due today. */
/** Runs every hour: pushes to the devices whose chosen hour it is and that have something due. */
export async function sendDue(env, today = vnToday(), hour = vnHour()) {
  let cursor;
  const result = { sent: 0, removed: 0, failed: 0 };
  do {
    const page = await env.PUSH.list({ prefix: 'device:', cursor });
    for (const { name } of page.keys) {
      const device = JSON.parse((await env.PUSH.get(name)) ?? 'null');
      if (!device || (device.hour ?? DEFAULT_HOUR) !== hour || !device.reminders.some((r) => r.date === today)) continue;
      const status = await sendPush(env, device.subscription).catch(() => 0);
      if (status === 404 || status === 410) {
        // The subscription is gone (app removed or notifications turned off).
        await env.PUSH.delete(name);
        result.removed++;
      } else if (status >= 200 && status < 300) result.sent++;
      else result.failed++;
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return result;
}

export default {
  fetch: (request, env) => handle(request, env),
  scheduled: (_event, env, ctx) => ctx.waitUntil(sendDue(env).then((r) => console.log('push', JSON.stringify(r)))),
};
