/**
 * Recording from one typed line ("cà phê 45k momo", "lương 25tr vcb", "+200k lì xì hôm qua")
 * or a pasted bank balance message ("TK 0071… -45,000VND luc 07-12-2026 … ND: Highlands").
 * Rules only, no AI: the user's own notes first, then common words, then category names.
 * With someone who has a debt book: "trả hộ Nam 50k" / "cho Nam vay 2tr" (lending),
 * "Nam trả hộ cơm 50k" / "mượn Nam ăn trưa 50k" (they paid, you spent), "vay Nam 2tr".
 */
import { MAX_AMOUNT, parseNumber } from './amount';
import { categoriesFor, categoryType, parentCategoryId } from './categories';
import { parseISODate } from './dates';
import { normalizeText } from './filters';
import { CATEGORY_ALIASES } from './importer';
import { addPerson, NEW_PERSON_ID, people } from './debts';
import { addDays } from './periods';
import { activeSources } from './sources';
import { lastUsed, type TransactionInput } from './transactions';
import type { AppData, TransactionType } from './types';

/** Common words → category (accents dropped). Longer phrases win over shorter ones. */
const KEYWORDS: Record<string, string> = {
  // Ăn uống
  'ca phe': 'food.coffee', cafe: 'food.coffee', cf: 'food.coffee', coffee: 'food.coffee', 'tra sua': 'food.coffee',
  highlands: 'food.coffee', starbucks: 'food.coffee', 'phuc long': 'food.coffee', katinat: 'food.coffee',
  'tra chanh': 'food.coffee', 'sinh to': 'food.coffee', 'nuoc ep': 'food.coffee',
  'an sang': 'food.eating_out', 'an trua': 'food.eating_out', 'an toi': 'food.eating_out', com: 'food.eating_out',
  bun: 'food.eating_out', pho: 'food.eating_out', 'banh mi': 'food.eating_out', lau: 'food.eating_out',
  'bun bo': 'food.eating_out', 'hu tieu': 'food.eating_out', mi: 'food.eating_out', chao: 'food.eating_out',
  xoi: 'food.eating_out', kfc: 'food.eating_out', lotteria: 'food.eating_out', pizza: 'food.eating_out',
  'an ngoai': 'food.eating_out', 'shopee food': 'food.eating_out', grabfood: 'food.eating_out', 'grab food': 'food.eating_out',
  'di cho': 'food.groceries', 'sieu thi': 'food.groceries', 'bach hoa xanh': 'food.groceries', bhx: 'food.groceries',
  winmart: 'food.groceries', coopmart: 'food.groceries', 'co op': 'food.groceries', aeon: 'food.groceries',
  rau: 'food.groceries', thit: 'food.groceries', trung: 'food.groceries',
  'an vat': 'food.snacks', banh: 'food.snacks', keo: 'food.snacks', kem: 'food.snacks', snack: 'food.snacks',
  // Di chuyển
  xang: 'transport.fuel', 'do xang': 'transport.fuel',
  grab: 'transport.ride_hailing', 'xanh sm': 'transport.ride_hailing', taxi: 'transport.ride_hailing',
  gojek: 'transport.ride_hailing', 'xe om': 'transport.ride_hailing',
  'gui xe': 'transport.parking', 'giu xe': 'transport.parking',
  'rua xe': 'transport.maintenance', 'sua xe': 'transport.maintenance', 'thay nhot': 'transport.maintenance',
  've xe': 'transport.tickets', 've tau': 'transport.tickets', 'xe khach': 'transport.tickets', 'xe buyt': 'transport.tickets',
  metro: 'transport.tickets',
  // Hoá đơn
  'tien dien': 'bills.electricity', 'tien nuoc': 'bills.water', internet: 'bills.internet', wifi: 'bills.internet',
  'nap the': 'bills.phone', 'cuoc dien thoai': 'bills.phone', '4g': 'bills.phone', gas: 'bills.gas',
  'tien net': 'bills.internet', 'mua dien thoai': 'shopping.electronics',
  netflix: 'bills.streaming', spotify: 'bills.streaming', youtube: 'bills.streaming', icloud: 'bills.streaming',
  'google one': 'bills.streaming', chatgpt: 'bills.streaming',
  // Nhà cửa
  'tien nha': 'housing.rent', 'thue nha': 'housing.rent', 'tien phong': 'housing.rent',
  'phi quan ly': 'housing.management_fee', 'sua nha': 'housing.repair',
  // Mua sắm
  'quan ao': 'shopping.clothes', 'ao thun': 'shopping.clothes', 'ao khoac': 'shopping.clothes',
  giay: 'shopping.shoes', dep: 'shopping.shoes', 'tai nghe': 'shopping.electronics', 'my pham': 'shopping.cosmetics',
  'kem chong nang': 'shopping.cosmetics', 'sua rua mat': 'shopping.cosmetics', 'dau goi': 'shopping.personal',
  shopee: 'shopping', lazada: 'shopping', tiki: 'shopping', 'tiktok shop': 'shopping',
  // Giải trí
  phim: 'entertainment.movies', cgv: 'entertainment.movies', game: 'entertainment.games',
  'da bong': 'entertainment.sports', 'cau long': 'entertainment.sports', pickleball: 'entertainment.sports',
  tennis: 'entertainment.sports', boi: 'entertainment.sports',
  // Sức khoẻ
  kham: 'health.doctor', 'bac si': 'health.doctor', 'nha khoa': 'health.doctor', 'benh vien': 'health.doctor',
  thuoc: 'health.medicine', gym: 'health.gym', yoga: 'health.gym', 'cat toc': 'health.beauty', 'goi dau': 'health.beauty',
  nail: 'health.beauty', spa: 'health.beauty',
  // Giáo dục, gia đình, bạn bè, quà
  'hoc phi': 'education.tuition', sach: 'education.books', 'khoa hoc': 'education.courses',
  'bo me': 'family.parents', 'ba me': 'family.parents', 'bim ta': 'family.children', 'sua bot': 'family.children',
  'hen ho': 'friends.dating', nhau: 'friends.parties', tiec: 'friends.parties', bia: 'friends.parties',
  'dam cuoi': 'gifts.ceremonies', 'mung cuoi': 'gifts.ceremonies', 'dam gio': 'gifts.ceremonies',
  'tu thien': 'gifts.charity', 'ung ho': 'gifts.charity', 'qua tang': 'gifts.presents', 'mua qua': 'gifts.presents',
  'sinh nhat': 'gifts.presents',
  // Du lịch
  've may bay': 'travel.flights', vietjet: 'travel.flights', 'khach san': 'travel.hotel', homestay: 'travel.hotel',
  airbnb: 'travel.hotel', agoda: 'travel.hotel',
  // Phí
  'phi ngan hang': 'fees.bank', 'phi sms': 'fees.bank', 'phi thuong nien': 'fees.bank',
  // Thu
  luong: 'salary', thuong: 'bonus', 'li xi': 'gifted', 'mung tuoi': 'gifted', 'duoc cho': 'gifted', 'duoc tang': 'gifted',
  'tien lai': 'interest', 'lai tiet kiem': 'interest', 'hoan tien': 'cashback', cashback: 'cashback',
  'ban do': 'selling', 'thanh ly': 'selling',
};

/** Short forms people type, read as the full words (after accents are dropped). */
const SHORT_FORMS: Record<string, string> = {
  ts: 'tra sua', dt: 'dien thoai', dc: 'duoc', sn: 'sinh nhat', ck: 'chuyen khoan',
  hum: 'hom', hqa: 'hqua', hwa: 'hqua', hnai: 'hnay',
};

/** Each word replaced by its full form ("ts" → "tra sua"). */
const expandShort = (words: string) =>
  words
    .split(' ')
    .map((w) => SHORT_FORMS[w] ?? w)
    .join(' ');

const UNITS: Record<string, number> = { k: 1e3, nghin: 1e3, ngan: 1e3, tr: 1e6, trieu: 1e6, cu: 1e6, m: 1e6, ty: 1e9, d: 1, vnd: 1 };

/** "45k", "1tr2", "1,5tr", "45.000", "500" (= 500.000? no: 500k) and the unit as its own word. */
function readAmount(token: string, next?: string): { amount: number; words: number } | null {
  const joined = next && UNITS[next] !== undefined && /^[\d.,]+$/.test(token) ? token + next : token;
  const m = /^([\d.,]+)(k|nghin|ngan|tr|trieu|cu|m|ty|d|vnd)?(\d{1,3})?$/.exec(joined);
  if (!m) return null;
  if (m[3] && (!m[2] || UNITS[m[2]] < 1e3)) return null;
  const n = parseNumber(m[1]);
  if (n === null || n <= 0) return null;
  const unit = m[2] ? UNITS[m[2]] : 1;
  let amount = n * unit + (m[3] ? Number(`0.${m[3]}`) * unit : 0);
  // As on the keypad: under 1000 means thousands.
  if (unit === 1 && amount < 1000) amount *= 1000;
  amount = Math.round(amount);
  return amount <= MAX_AMOUNT ? { amount, words: joined === token ? 1 : 2 } : null;
}

function readDate(text: string, today: string): string | null {
  const m = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?$/.exec(text);
  if (!m) return null;
  const pad = (n: string) => n.padStart(2, '0');
  const year = m[3] ? (m[3].length === 2 ? `20${m[3]}` : m[3]) : today.slice(0, 4);
  let iso = `${year}-${pad(m[2])}-${pad(m[1])}`;
  if (!parseISODate(iso)) return null;
  // "28/12" typed in January is last year's.
  if (!m[3] && iso > today) iso = `${Number(year) - 1}${iso.slice(4)}`;
  return iso;
}

/** Monday = 0 … Sunday = 6, after "thứ" ("thứ 2", "thứ hai"…). */
const WEEKDAYS: Record<string, number> = { '2': 0, '3': 1, '4': 2, '5': 3, '6': 4, '7': 5, hai: 0, ba: 1, tu: 2, nam: 3, sau: 4, bay: 5 };

const weekdayOf = (iso: string) => (parseISODate(iso)!.getDay() + 6) % 7;

/** A day of this month ("ngày 5"), of last month or of a given month; never in the future. */
function dayOfMonth(today: string, day: number, monthsBack: number, month: number | null): string | null {
  const thisMonth = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1;
  const at = (index: number) =>
    `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  let index = month === null ? thisMonth - monthsBack : thisMonth - (Number(today.slice(5, 7)) - month);
  // "ngày 28" typed on the 3rd is last month's ("ngày 31": the last month that has one);
  // "ngày 5 tháng 12" typed in January, last year's.
  const plainDay = month === null && monthsBack === 0;
  for (let tries = 0; tries < (plainDay ? 3 : 2); tries++, index -= plainDay ? 1 : 12) {
    if (at(index) <= today && parseISODate(at(index))) return at(index);
  }
  return null;
}

/** "hôm qua", "3 ngày trước", "ngày 5", "ngày 5 tháng trước", "thứ 2 tuần trước", "tuần trước", "05/12"… */
function readDatePhrase(norm: string[], i: number, today: string): { date: string; words: number } | null {
  const w = (k: number) => norm[i + k] ?? '';
  const number = (k: number, max: number) => {
    const n = /^\d{1,2}$/.test(w(k)) && UNITS[w(k + 1)] === undefined ? Number(w(k)) : 0;
    return n >= 1 && n <= max ? n : 0;
  };
  const pair = `${w(0)} ${w(1)}`;
  if (pair === 'hom nay' || w(0) === 'hnay') return { date: today, words: pair === 'hom nay' ? 2 : 1 };
  if (pair === 'hom qua' || pair === 'hom kia') return { date: addDays(today, pair === 'hom qua' ? -1 : -2), words: 2 };
  if (w(0) === 'hqua' || w(0) === 'hkia') return { date: addDays(today, w(0) === 'hqua' ? -1 : -2), words: 1 };
  const lastWeek = (k: number) => w(k) === 'tuan' && (w(k + 1) === 'truoc' || w(k + 1) === 'roi');

  // "3 ngày trước", "2 hôm trước"
  const ago = number(0, 60);
  if (ago && (w(1) === 'ngay' || w(1) === 'hom') && w(2) === 'truoc') return { date: addDays(today, -ago), words: 3 };

  // "ngày 5", "ngày 5 tháng trước", "ngày 5 tháng 11"
  if (w(0) === 'ngay' && number(1, 31)) {
    const day = number(1, 31);
    let date: string | null;
    let words = 2;
    if (w(2) === 'thang' && (w(3) === 'truoc' || w(3) === 'roi')) {
      date = dayOfMonth(today, day, 1, null);
      words = 4;
    } else if (w(2) === 'thang' && number(3, 12)) {
      date = dayOfMonth(today, day, 0, number(3, 12));
      words = 4;
    } else date = dayOfMonth(today, day, 0, null);
    return date ? { date, words } : null;
  }

  // "thứ 2", "thứ hai", "t2", "chủ nhật", "cn", then maybe "tuần trước"
  let weekday: number | null = null;
  let words = 1;
  if (w(0) === 'thu' && WEEKDAYS[w(1)] !== undefined && UNITS[w(2)] === undefined) {
    weekday = WEEKDAYS[w(1)];
    words = 2;
  } else if (pair === 'chu nhat') {
    weekday = 6;
    words = 2;
  } else if (/^t[2-7]$/.test(w(0))) weekday = Number(w(0)[1]) - 2;
  else if (w(0) === 'cn') weekday = 6;
  if (weekday !== null) {
    const monday = addDays(today, -weekdayOf(today));
    if (lastWeek(words)) return { date: addDays(monday, weekday - 7), words: words + 2 };
    return { date: addDays(today, -((weekdayOf(today) - weekday + 7) % 7)), words };
  }
  if (lastWeek(0)) return { date: addDays(today, -7), words: 2 };

  const typed = readDate(w(0), today);
  return typed ? { date: typed, words: 1 } : null;
}

/** Words without accents or punctuation, for matching. */
const plain = (text: string) =>
  normalizeText(text)
    .replace(/[^a-z0-9.,/+-]+/g, ' ')
    .trim();

const hasPhrase = (words: string, phrase: string) => phrase !== '' && ` ${words} `.includes(` ${phrase} `);

/** The category a note means, and how sure: the user's own history beats general words. */
function guessCategory(
  data: AppData,
  note: string,
  type: TransactionType | null,
): { categoryId: string; sourceId?: string } | null {
  const words = expandShort(plain(note).replace(/[.,/+-]/g, ' ').replace(/\s+/g, ' ').trim());
  if (!words) return null;
  const fits = (categoryId: string) => {
    const t = categoryType(parentCategoryId(data, categoryId));
    return !!t && (type === null || t === type);
  };
  const exists = (categoryId: string) =>
    categoryId === parentCategoryId(data, categoryId) || data.subcategories.some((s) => s.id === categoryId && !s.hidden);

  // Written the same way before: same category and account.
  const history = [...data.transactions].reverse().filter((t) => t.type !== 'transfer' && t.note && fits(t.categoryId));
  const same = history.find((t) => expandShort(plain(t.note).replace(/[.,/+-]/g, ' ').replace(/\s+/g, ' ').trim()) === words);
  if (same) return { categoryId: same.categoryId, sourceId: same.sourceId };

  const phrases: [string, string][] = [];
  for (const [phrase, id] of Object.entries(KEYWORDS)) phrases.push([phrase, id]);
  for (const [phrase, id] of Object.entries(CATEGORY_ALIASES)) phrases.push([phrase, id]);
  for (const s of data.subcategories) {
    if (s.hidden) continue;
    for (const part of normalizeText(s.label).split('/')) phrases.push([part.trim(), s.id]);
  }
  for (const c of [...categoriesFor('expense'), ...categoriesFor('income')]) phrases.push([normalizeText(c.label), c.id]);
  // A past note inside this one ("highlands" in "highlands nguyễn huệ").
  for (const t of history) {
    const past = expandShort(plain(t.note).replace(/[.,/+-]/g, ' ').replace(/\s+/g, ' ').trim());
    if (past.length >= 4) phrases.push([past, t.categoryId]);
  }
  const best = phrases
    .filter(([phrase, id]) => hasPhrase(words, phrase) && exists(id) && fits(id))
    .sort((a, b) => b[0].length - a[0].length)[0];
  return best ? { categoryId: best[1] } : null;
}

/** Short names people use for banks (accents and spaces dropped from the account name). */
const BANK_SHORT: Record<string, string[]> = {
  vietcombank: ['vcb'],
  techcombank: ['tcb', 'techcom'],
  vietinbank: ['vtb', 'ctg', 'vietin'],
  agribank: ['agr', 'agri'],
  sacombank: ['stb', 'sacom'],
  tpbank: ['tpb', 'tp bank'],
  vpbank: ['vpb', 'vp bank'],
  mbbank: ['mb', 'mb bank'],
  hdbank: ['hdb'],
  bidv: [],
  acb: [],
};

/** The account named in the text ("momo", "vcb", "tiền mặt"). */
function findSource(data: AppData, words: string): { id: string; phrase: string } | null {
  const names: [string, string][] = [];
  for (const s of activeSources(data)) {
    if (s.kind === 'person') continue;
    names.push([plain(s.name), s.id]);
    // "VCB" for an account named "Vietcombank – Lương", and the other way round.
    const compact = plain(s.name).replace(/[^a-z0-9]/g, '');
    for (const [bank, shorts] of Object.entries(BANK_SHORT)) {
      if (compact.includes(bank)) for (const short of shorts) names.push([short, s.id]);
      if (shorts.some((short) => compact === short.replace(/ /g, ''))) names.push([bank, s.id]);
    }
    if (s.kind === 'cash') for (const alias of ['tien mat', 'tm', 'cash']) names.push([alias, s.id]);
  }
  const best = names.filter(([n]) => hasPhrase(words, n)).sort((a, b) => b[0].length - a[0].length)[0];
  return best ? { id: best[1], phrase: best[0] } : null;
}

function fallbackSource(data: AppData, type: TransactionType): string {
  const active = activeSources(data).filter((s) => s.kind !== 'person');
  const last = lastUsed(data, type)?.sourceId;
  return (last && active.some((s) => s.id === last) ? last : active[0]?.id) ?? '';
}

/** You paid for them or gave them money: written before their name. */
const LEND_BEFORE = ['cho vay', 'cho muon', 'tra ho', 'tra giup', 'tra gium', 'tra dum', 'mua ho', 'mua giup', 'mua gium', 'ung cho'];
/** They paid for you: written after their name. */
const PAID_AFTER = ['tra ho', 'tra giup', 'tra gium', 'tra dum', 'mua ho', 'mua giup', 'mua gium', 'tra truoc', 'ung truoc', 'ung'];
/** Borrowed from them: written before their name ("mượn Nam", "mượn tiền Nam"). */
const BORROW_BEFORE = ['vay', 'muon'];
/** Borrowed from them: written after their name ("Nam cho mượn"). */
const BORROW_AFTER = ['cho muon', 'cho vay'];
/** Words before a name that belong to it ("chị Lan"). */
const KIN = ['anh', 'chi', 'em', 'co', 'chu', 'bac', 'di', 'cau', 'mo', 'ong', 'ba', 'ban', 'thay'];
/** Words next to a lending word that are not someone new (as typed, accents kept). */
const NOT_NAMES = new Set(
  'tiền mua ăn đi để cho người thêm lại của với trả nợ hộ giùm giúp dùm đồ ngân app thẻ ví tài khoản gì đó này nữa luôn rồi tạm'.split(' '),
);

/** Lending or borrowing, with whom: someone with a debt book, or a new name to open one for. */
export interface QuickDebt {
  kind: 'lend' | 'paid' | 'borrow';
  personId?: string;
  newName?: string;
}

/** A person next to a lending / borrowing word; marks those words used. */
function readDebt(data: AppData, norm: string[], tokens: string[], used: Set<number>): QuickDebt | null {
  const free = (i: number) => (i >= 0 && i < norm.length && !used.has(i) ? norm[i] : '');
  const take = (...indexes: number[]) => indexes.forEach((i) => used.add(i));

  /** The lending word around the name at [start, end), if any. */
  function around(start: number, end: number): QuickDebt['kind'] | null {
    const after2 = `${free(end)} ${free(end + 1)}`;
    if (free(start - 1) === 'cho' && (free(end) === 'vay' || free(end) === 'muon')) {
      take(start - 1, end);
      return 'lend';
    }
    if (LEND_BEFORE.includes(`${free(start - 2)} ${free(start - 1)}`)) {
      take(start - 2, start - 1);
      return 'lend';
    }
    if (BORROW_AFTER.includes(after2)) {
      take(end, end + 1);
      return 'borrow';
    }
    const paid = PAID_AFTER.find((w) => (w.includes(' ') ? after2 === w : free(end) === w));
    if (paid) {
      take(end, ...(paid.includes(' ') ? [end + 1] : []));
      return 'paid';
    }
    // "mượn Nam", "mượn tiền Nam" (not "cho mượn")
    const verb = free(start - 1) === 'tien' ? start - 2 : start - 1;
    if (BORROW_BEFORE.includes(free(verb)) && free(verb - 1) !== 'cho') {
      take(verb, start - 1);
      return 'borrow';
    }
    return null;
  }

  // Someone with a debt book, the longest name first.
  let person: { id: string; start: number; end: number } | null = null;
  for (const p of people(data)) {
    const name = plain(p.name).replace(/[.,/+-]/g, ' ').split(/\s+/).filter(Boolean);
    if (name.length === 0 || (person && person.end - person.start >= name.length)) continue;
    for (let i = 0; i + name.length <= norm.length; i++) {
      if (name.every((w, k) => free(i + k) === w)) {
        person = { id: p.id, start: i, end: i + name.length };
        break;
      }
    }
  }
  if (person) {
    const kind = around(person.start, person.end);
    if (!kind) return null; // Just a name in the note ("quà sinh nhật Nam").
    take(...Array.from({ length: person.end - person.start }, (_, k) => person.start + k));
    return { kind, personId: person.id };
  }

  // Someone new: one word (or "chị Lan") right next to a lending word.
  const word = (i: number) =>
    /^[a-z]+$/.test(free(i)) && !NOT_NAMES.has(tokens[i].toLowerCase()) && KEYWORDS[norm[i]] === undefined;
  for (let i = 0; i < norm.length; i++) {
    if (!word(i)) continue;
    const end = KIN.includes(norm[i]) && word(i + 1) ? i + 2 : i + 1;
    const kind = around(i, end);
    if (!kind) continue;
    take(...Array.from({ length: end - i }, (_, k) => i + k));
    const name = tokens
      .slice(i, end)
      .map((t, k) => (k === end - i - 1 ? t.charAt(0).toUpperCase() + t.slice(1) : t.toLowerCase()))
      .join(' ');
    return { kind, newName: name };
  }
  return null;
}

/** What a typed line means; `newPerson` names a debt book to open, used as NEW_PERSON_ID. */
export type QuickInput = TransactionInput & { newPerson?: string };

/** Opens the debt book a typed line asks for (under `id`) and points the transaction at it. */
export function openNewPerson(data: AppData, quick: QuickInput, id: string): { data: AppData; input: TransactionInput } {
  const { newPerson, ...input } = quick;
  if (!newPerson) return { data, input };
  const swap = (v: string) => (v === NEW_PERSON_ID ? id : v);
  return {
    data: addPerson(data, { name: newPerson, owed: 0 }, id),
    input: { ...input, sourceId: swap(input.sourceId), ...(input.toSourceId ? { toSourceId: swap(input.toSourceId) } : {}) },
  };
}

/** A bank's balance-change message: the signed amount, its date and the transfer note. */
function readBankMessage(text: string, today: string) {
  const norm = normalizeText(text);
  if (!/(so du|\bsd\b|so tien gd|giao dich|bien dong|\bgd\b)/.test(norm)) return null;
  const m = /(?<![\w.,])([+-])\s?(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(?:vnd|d|₫)?/i.exec(norm.replace(/−/g, '-'));
  if (!m) return null;
  const amount = parseNumber(m[2]);
  if (!amount) return null;
  const dateMatch = /(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})/.exec(norm);
  const date = dateMatch ? readDate(dateMatch[0], today) : null;
  const noteMatch = /(?:\bND\b|N[oộ]i dung|M[oô] t[aả]|Description)\s*[:：]?\s*(.+)$/i.exec(text);
  const note = noteMatch ? noteMatch[1].trim().slice(0, 80) : '';
  return { type: (m[1] === '+' ? 'income' : 'expense') as TransactionType, amount, date: date ?? today, note };
}

/** What the line means, or null when it has no amount. */
export function parseQuickText(data: AppData, text: string, today: string): QuickInput | null {
  const raw = text.replace(/\s+/g, ' ').trim();
  if (!raw) return null;

  const bank = readBankMessage(raw, today);
  if (bank) {
    const guess = guessCategory(data, bank.note, bank.type);
    const named = findSource(data, plain(raw));
    return {
      type: bank.type,
      amount: bank.amount,
      date: bank.date,
      categoryId: guess?.categoryId ?? (bank.type === 'income' ? 'other_income' : 'other'),
      sourceId: named?.id ?? fallbackSource(data, bank.type),
      note: bank.note,
    };
  }

  const tokens = raw.split(' ');
  const norm = tokens.map((t) =>
    expandShort(
      normalizeText(t)
        .replace(/[^a-z0-9.,/+-]/g, '')
        .replace(/[.,]+$/, ''),
    ),
  );
  const used = new Set<number>();
  let type: TransactionType | null = null;
  let amount: number | null = null;
  let date = today;

  // Dates first: "thứ 2", "ngày 5", "3 ngày trước" hold numbers that are not the amount.
  for (let i = 0; i < norm.length; i++) {
    const read = readDatePhrase(norm, i, today);
    if (!read) continue;
    date = read.date;
    for (let k = 0; k < read.words; k++) used.add(i + k);
    i += read.words - 1;
  }

  for (let i = 0; i < norm.length; i++) {
    if (used.has(i)) continue;
    let token = norm[i];
    if (amount === null) {
      const sign = /^[+-]/.exec(token)?.[0];
      if (sign) token = token.slice(1);
      const read = token ? readAmount(token, norm[i + 1]) : null;
      if (read) {
        amount = read.amount;
        if (sign) type = sign === '+' ? 'income' : 'expense';
        for (let k = 0; k < read.words; k++) used.add(i + k);
        i += read.words - 1;
        continue;
      }
    }
  }
  if (amount === null) return null;

  // The account, matched on whole words and taken out of the note.
  const rest = () => norm.filter((_, i) => !used.has(i)).join(' ');
  const named = findSource(data, rest());
  if (named) {
    const size = named.phrase.split(' ').length;
    const free = norm.map((_, i) => i).filter((i) => !used.has(i));
    for (let j = 0; j + size <= free.length; j++) {
      if (free.slice(j, j + size).map((i) => norm[i]).join(' ') === named.phrase) {
        free.slice(j, j + size).forEach((i) => used.add(i));
        break;
      }
    }
  }

  const debt = readDebt(data, norm, tokens, used);
  const note = tokens.filter((_, i) => !used.has(i)).join(' ').trim();
  if (debt) {
    const personId = debt.personId ?? NEW_PERSON_ID;
    const base = { amount, date, note, ...(debt.newName ? { newPerson: debt.newName } : {}) };
    const spent = debt.kind !== 'lend' && guessCategory(data, note, 'expense');
    // They paid for something you spent on: your expense, paid from their book.
    if (spent || debt.kind === 'paid') {
      return { ...base, type: 'expense', categoryId: (spent && spent.categoryId) || 'other', sourceId: personId };
    }
    const own = named?.id ?? fallbackSource(data, debt.kind === 'lend' ? 'expense' : 'income');
    return debt.kind === 'lend'
      ? { ...base, type: 'transfer', categoryId: '', sourceId: own, toSourceId: personId }
      : { ...base, type: 'transfer', categoryId: '', sourceId: personId, toSourceId: own };
  }
  const guess = guessCategory(data, note, type);
  const finalType: TransactionType = type ?? (guess ? categoryType(parentCategoryId(data, guess.categoryId))! : 'expense');
  const historySource = guess?.sourceId && activeSources(data).some((s) => s.id === guess.sourceId) ? guess.sourceId : undefined;
  return {
    type: finalType,
    amount,
    date,
    categoryId: guess?.categoryId ?? (finalType === 'income' ? 'other_income' : 'other'),
    sourceId: named?.id ?? historySource ?? fallbackSource(data, finalType),
    note,
  };
}
