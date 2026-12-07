// Takes the pictures for the in-app guide (Settings → Hướng dẫn sử dụng) from the running app,
// with made-up sample data, in light and dark mode, into public/guide/<name>-<theme>.webp.
//
//   npm run dev                      # in another terminal
//   node scripts/guide-shots.mjs     # APP=http://localhost:5173/ CHROME=/path/to/chrome
//
// Run it again when the screens it shows change. Needs Google Chrome; no dependencies.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = process.env.APP ?? 'http://localhost:5173/';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = fileURLToPath(new URL('../public/guide/', import.meta.url));
const PORT = 9341;
mkdirSync(OUT, { recursive: true });

// ---------- Sample data (made up), dated around today ----------
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return iso(d);
};
const tx = [];
let n = 0;
const add = (date, type, amount, categoryId, sourceId, note = '', extra = {}) =>
  tx.push({ id: `g${++n}`, type, amount, date, categoryId, sourceId, note, ...extra });
add(day(-6), 'expense', 45_000, 'food.coffee', 'momo', 'Highlands');
add(day(-5), 'expense', 230_000, 'food.groceries', 'cash', 'Đi chợ');
add(day(-4), 'expense', 2_600_000, 'housing.rent', 'vcb', 'Tiền nhà');
add(day(-3), 'expense', 650_000, 'entertainment', 'card', 'Xem phim + ăn tối');
add(day(-2), 'transfer', 500_000, '', 'vcb', '', { toSourceId: 'nam' });
add(day(-1), 'expense', 60_000, 'transport.ride_hailing', 'momo', 'Grab');
add(day(0), 'expense', 35_000, 'food.eating_out', 'cash', 'Bún bò');
add(day(0), 'expense', 520_000, 'food.eating_out', 'vcb', 'Lẩu với bạn');
add(day(0), 'income', 2_000, 'interest', 'momo', 'Điều chỉnh số dư');
// Statement closed 5 days ago, due in 5: the card reminder shows without being overdue.
const statementDay = Number(day(-5).slice(8));
const dueDay = Number(day(5).slice(8));
const data = {
  version: 2,
  transactions: tx,
  sources: [
    { id: 'cash', name: 'Tiền mặt', kind: 'cash', openingBalance: 1_200_000 },
    { id: 'vcb', name: 'Vietcombank', kind: 'bank', openingBalance: 9_500_000 },
    { id: 'momo', name: 'MoMo', kind: 'ewallet', openingBalance: 1_500_000 },
    { id: 'pay', name: 'TPBank – Trả thẻ', kind: 'bank', openingBalance: 300_000 },
    { id: 'card', name: 'Thẻ VIB', kind: 'credit_card', openingBalance: -1_000_000, creditLimit: 30_000_000, paymentSourceId: 'pay', cardPayMode: 'reserve', statementDay, dueDay },
    { id: 'save', name: 'Tiết kiệm', kind: 'savings', openingBalance: 20_000_000 },
    { id: 'nam', name: 'Nam', kind: 'person', openingBalance: 0, dueDate: day(2) },
  ],
  settings: { periodStartDay: 10, periodStartOverrides: {}, paydayShift: 'before', trackingStart: day(-20), onboarded: true },
  recurring: [
    { id: 'r1', label: 'Internet', type: 'expense', amount: 250_000, estimated: false, categoryId: 'bills.internet', sourceId: 'vcb', note: '', schedule: { kind: 'monthly', day: Number(day(0).slice(8)), everyMonths: 1 }, startDate: day(0), skipped: [] },
  ],
  templates: [
    { id: 'q1', label: 'Cà phê 45k', type: 'expense', amount: 45_000, categoryId: 'food.coffee', sourceId: 'momo', note: '' },
    { id: 'q2', label: 'Gửi xe 5k', type: 'expense', amount: 5_000, categoryId: 'transport.parking', sourceId: 'cash', note: '' },
    { id: 'q3', label: 'Ăn trưa 50k', type: 'expense', amount: 50_000, categoryId: 'food.eating_out', sourceId: 'cash', note: '' },
  ],
  events: [],
  goals: [],
  budget: {
    mode: 'balance', total: 0, weeklyFlexible: 0, fixedEstimates: { 'housing.rent': 2_600_000 }, periodEstimates: {},
    dayWeighting: 'equal', weekendShare: 0.65, fixedDone: {}, categoryLimits: {}, groupOverrides: {}, totalOverrides: {},
  },
};

// ---------- Chrome over the DevTools protocol ----------
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'guide-'))}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  try {
    target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  } catch {
    await sleep(200);
  }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const i = ++id;
    pending.set(i, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const js = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const click = async (text, selector = 'button') => {
  await js(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((b) => b.textContent.replace(/\\s+/g, ' ').includes(${JSON.stringify(text)}));
    if (!el) throw new Error('not found: ' + ${JSON.stringify(text)});
    el.click();
    return true;
  })()`);
  await sleep(450);
};
const tab = (label) => click(label, '.tab-bar button');

/** Sticky bars and floating buttons would sit on top of cropped pictures. */
const STILL = `.summary-sticky{position:static!important}.tab-bar,.fab{display:none!important}`;
const still = (on) =>
  js(`(() => { document.getElementById('guide-still')?.remove(); if (${on}) { const s = document.createElement('style'); s.id = 'guide-still'; s.textContent = ${JSON.stringify(STILL)}; document.head.append(s); } return true; })()`);

/** Saves the area covering the matched elements (or the whole screen). */
async function shot(name, theme, selectors) {
  let clip;
  await still(!!selectors);
  if (selectors) {
    const box = await js(`(() => {
      const els = ${JSON.stringify(selectors)}.flatMap((s) => [...document.querySelectorAll(s)].slice(0, 1));
      if (els.length === 0) throw new Error('nothing for ${name}');
      const r = els.map((e) => e.getBoundingClientRect());
      const top = Math.min(...r.map((x) => x.top)) + scrollY, bottom = Math.max(...r.map((x) => x.bottom)) + scrollY;
      return { x: 0, y: Math.max(top - 10, 0), width: innerWidth, height: bottom - top + 20 };
    })()`);
    clip = { ...box, scale: 1 };
  }
  const r = await send('Page.captureScreenshot', { format: 'webp', quality: 72, captureBeyondViewport: !!clip, ...(clip ? { clip } : {}) });
  await still(false);
  writeFileSync(join(OUT, `${name}-${theme}.webp`), Buffer.from(r.data, 'base64'));
  console.log('saved', `${name}-${theme}.webp`);
}

async function load() {
  await send('Page.navigate', { url: APP });
  await sleep(1800);
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await load();
await js(`localStorage.setItem('expense-app:data', ${JSON.stringify(JSON.stringify(data))}); true`);

try {
  for (const theme of ['light', 'dark']) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    await load();
    await shot('week', theme, ['.summary-sticky']);
    await shot('todo', theme, ['.due-card']);
    await shot('quick', theme, ['.quick-bar']);
    const quickText = (text) =>
      js(`(() => {
        const input = document.querySelector('.quick-entry input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(text)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
    await quickText('cà phê 45k momo');
    await sleep(300);
    await shot('quick-entry', theme, ['.quick-entry']);
    await quickText('');
    // A day showing its limit and a row tagged as not day-to-day spending.
    await js(`[...document.querySelectorAll('.day-group')].find((g) => g.querySelector('.daily-tag')).id = 'guide-day'; true`);
    await shot('day', theme, ['#guide-day']);
    await js(`scrollTo(0, 0); true`);
    await click('Kỳ lương hiện tại', '.period-label');
    await shot('range', theme, ['.range-bar']);
    await click('Kỳ lương', '.range-kinds button');

    await click('', '.fab');
    await shot('add', theme);
    await click('Xong', '.keypad button');
    await click('Vay/nợ', '.segmented button');
    await shot('debt', theme, ['form.card.form']);
    await click('Huỷ');

    await tab('Tài khoản');
    await shot('accounts', theme, ['.hero', '.list']);
    await js(`[...document.querySelectorAll('.list-row')].find((r) => r.textContent.includes('Thẻ VIB')).closest('li').id = 'guide-card'; true`);
    await shot('card', theme, ['#guide-card']);

    await tab('Cài đặt');
    await click('Tài khoản & đồng bộ', '.settings-row');
    await shot('sign-in', theme, ['main .card']);
    await click('Cài đặt', '.back-row');
    await click('Sao lưu', '.settings-row');
    await shot('backup', theme, ['main .card']);
    await tab('Giao dịch');

    // Screens that need a signed-in account, from the dev-only preview (src/devPreview.tsx).
    await send('Page.navigate', { url: `${APP}?preview=data-password` });
    await sleep(1500);
    await js(`(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      for (const i of [...document.querySelectorAll('.password-input input')].slice(0, 2)) {
        set.call(i, 'Toi an pho 3 lan/tuan');
        i.dispatchEvent(new Event('input', { bubbles: true }));
      }
      document.querySelector('label.checkbox input').click();
      return true;
    })()`);
    await sleep(300);
    await shot('data-password', theme, ['form.card.form']);
    await send('Page.navigate', { url: `${APP}?preview=recovery` });
    await sleep(1500);
    await shot('recovery', theme, ['.recovery-dialog']);
    await load();
  }
} finally {
  ws.close();
  chrome.kill();
}
