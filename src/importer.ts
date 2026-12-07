/**
 * Importing transactions from a spreadsheet (CSV, Excel, pasted cells): which column holds
 * what, then each row turned into a transaction, matched to the app's categories and accounts.
 */
import { MAX_AMOUNT, parseNumber } from './amount';
import { categoriesFor, findCategory } from './categories';
import { isCurrency, toVND } from './currency';
import { parseISODate } from './dates';
import { addDays } from './periods';
import { normalizeText } from './filters';
import { newId } from './id';
import type { Cell } from './sheet';
import { importTransactions, type TransactionInput } from './transactions';
import type { AppData, Subcategory, TransactionType } from './types';

export type Field =
  | 'date'
  | 'amount'
  | 'expense'
  | 'income'
  | 'type'
  | 'category'
  | 'subcategory'
  | 'source'
  | 'toSource'
  | 'note'
  | 'event'
  | 'currency'
  | 'foreignAmount'
  | 'rate';

export type Mapping = Partial<Record<Field, number>>;

export const FIELD_LABELS: Record<Field, string> = {
  date: 'Ngày',
  amount: 'Số tiền',
  expense: 'Cột Chi riêng (nếu có)',
  income: 'Cột Thu riêng (nếu có)',
  type: 'Loại (Thu/Chi/Chuyển)',
  category: 'Danh mục',
  subcategory: 'Danh mục con',
  source: 'Tài khoản',
  toSource: 'Đến tài khoản',
  note: 'Ghi chú',
  event: 'Sự kiện',
  currency: 'Ngoại tệ',
  foreignAmount: 'Số tiền ngoại tệ',
  rate: 'Tỉ giá',
};

/** Header names (accents and case ignored) that mean each field, most specific first. */
const HEADERS: [Field, string[]][] = [
  ['subcategory', ['danh muc con', 'subcategory', 'muc con']],
  ['foreignAmount', ['so tien ngoai te', 'so tien goc', 'original amount', 'foreign amount']],
  ['toSource', ['den tai khoan', 'tai khoan nhan', 'to account', 'chuyen den']],
  ['expense', ['chi', 'tien chi', 'so tien chi', 'chi ra', 'expense', 'expenses', 'debit', 'ghi no', 'outflow', 'tien ra']],
  ['income', ['thu', 'tien thu', 'so tien thu', 'thu vao', 'income', 'credit', 'ghi co', 'inflow', 'tien vao']],
  ['date', ['ngay', 'ngay giao dich', 'ngay thang', 'thoi gian', 'date', 'transaction date', 'time', 'ngay chi']],
  ['amount', ['so tien', 'tien', 'amount', 'gia tri', 'value', 'money', 'thanh tien', 'so tien (vnd)']],
  ['type', ['loai', 'loai giao dich', 'type', 'kieu', 'thu/chi', 'thu chi']],
  ['category', ['danh muc', 'category', 'nhom', 'hang muc', 'muc', 'phan loai']],
  ['source', ['tai khoan', 'account', 'nguon tien', 'nguon', 'vi', 'wallet', 'tu tai khoan', 'thanh toan bang', 'tra bang']],
  ['note', ['ghi chu', 'note', 'notes', 'mo ta', 'description', 'noi dung', 'dien giai', 'memo', 'chi tiet']],
  ['event', ['su kien', 'event', 'chuyen di']],
  ['currency', ['ngoai te', 'currency', 'loai tien']],
  ['rate', ['ti gia', 'ty gia', 'rate', 'exchange rate']],
];

/** Starts that still mean a field when the whole name is longer ("Ngày giao dịch (GMT+7)"). */
const PREFIXES: [Field, string[]][] = [
  ['date', ['ngay', 'date']],
  ['note', ['ghi chu', 'mo ta', 'noi dung', 'dien giai', 'description']],
  ['amount', ['so tien', 'amount']],
];

/** Which column holds which field, guessed from the header row. */
export function guessMapping(header: Cell[]): Mapping {
  const names = header.map((h) => normalizeText(String(h)));
  const mapping: Mapping = {};
  const taken = new Set<number>();
  const take = (field: Field, index: number) => {
    if (index < 0 || mapping[field] !== undefined || taken.has(index)) return;
    mapping[field] = index;
    taken.add(index);
  };
  for (const [field, words] of HEADERS) take(field, names.findIndex((n, i) => !taken.has(i) && words.includes(n)));
  for (const [field, words] of PREFIXES) take(field, names.findIndex((n, i) => !taken.has(i) && words.some((w) => n.startsWith(w))));
  return mapping;
}

/** The header row names a date or an amount column. */
export function looksLikeHeader(mapping: Mapping): boolean {
  return mapping.date !== undefined && (mapping.amount !== undefined || mapping.expense !== undefined || mapping.income !== undefined);
}

// ---------- Dates ----------

export type DateOrder = 'dmy' | 'mdy';

const EXCEL_EPOCH = '1899-12-30';

/** Day-first unless some date can only be month-first (13/05 vs 05/13). */
export function guessDateOrder(cells: Cell[]): DateOrder {
  let dayFirst = false;
  let monthFirst = false;
  for (const cell of cells) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/.exec(String(cell).trim());
    if (!m) continue;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  return monthFirst && !dayFirst ? 'mdy' : 'dmy';
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A cell as YYYY-MM-DD: 05/12/2026, 5-12-26, 2026-12-05, "05/12/2026 14:30", or an Excel day number. */
export function parseDateCell(cell: Cell, order: DateOrder = 'dmy'): string | null {
  if (typeof cell === 'number' || /^\d{5}(\.\d+)?$/.test(String(cell).trim())) {
    const n = Math.floor(Number(cell));
    return n > 20_000 && n < 80_000 ? addDays(EXCEL_EPOCH, n) : null;
  }
  const text = String(cell).trim();
  let y: number, m: number, d: number;
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  const local = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?!\d)/.exec(text);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (local) {
    const [a, b] = [Number(local[1]), Number(local[2])];
    [d, m] = order === 'dmy' ? [a, b] : [b, a];
    y = Number(local[3]);
    if (y < 100) y += 2000;
  } else return null;
  const date = `${y}-${pad(m)}-${pad(d)}`;
  return parseISODate(date) ? date : null;
}

// ---------- Rows to transactions ----------

export interface ImportOptions {
  mapping: Mapping;
  /** The first row is a header, not data. */
  hasHeader: boolean;
  dateOrder: DateOrder;
  /** For rows whose account is empty or unknown. */
  defaultSourceId: string;
}

export interface ImportPlan {
  inputs: (TransactionInput & { id: string })[];
  /** New subcategories (under "Khác") for category names the app does not have. */
  newSubcategories: Subcategory[];
  /** Data rows that could not be read: 1-based row number in the file and why. */
  skipped: { row: number; reason: string }[];
  /** Rows already in the app (same day, type, amount, account and note). */
  duplicates: number;
  /** New rows past the per-import limit, left for another import. */
  overLimit: number;
  /** Account names in the file that match no account (recorded on the default one). */
  unknownSources: string[];
  counts: Record<TransactionType, number>;
  from?: string;
  to?: string;
}

/** New rows per import: keeps the cloud writes well inside Firestore's free daily quota. */
export const MAX_IMPORT_ROWS = 5000;

/** Common names from other apps and sheets for the app's own categories. */
export const CATEGORY_ALIASES: Record<string, string> = {
  'an uong': 'food', 'an': 'food', 'do an': 'food', 'food': 'food', 'food & drink': 'food', 'an ngoai': 'food',
  'di chuyen': 'transport', 'di lai': 'transport', 'xang xe': 'transport', 'transport': 'transport', 'transportation': 'transport',
  'mua sam': 'shopping', 'shopping': 'shopping',
  'hoa don': 'bills', 'tien ich': 'bills', 'bills': 'bills', 'utilities': 'bills', 'dien nuoc': 'bills',
  'nha cua': 'housing', 'nha': 'housing', 'tien nha': 'housing', 'thue nha': 'housing', 'housing': 'housing', 'rent': 'housing',
  'giai tri': 'entertainment', 'entertainment': 'entertainment',
  'suc khoe': 'health', 'y te': 'health', 'health': 'health',
  'ban be': 'friends', 'nguoi yeu': 'friends',
  'gia dinh': 'family', 'family': 'family',
  'giao duc': 'education', 'hoc tap': 'education', 'education': 'education',
  'du lich': 'travel', 'travel': 'travel',
  'qua tang': 'gifts', 'tu thien': 'gifts', 'gifts': 'gifts',
  'bao hiem': 'insurance', 'insurance': 'insurance',
  'phi': 'fees', 'le phi': 'fees', 'fees': 'fees',
  'khac': 'other', 'other': 'other', 'chi khac': 'other',
  'luong': 'salary', 'salary': 'salary',
  'thuong': 'bonus', 'bonus': 'bonus',
  'li xi': 'gifted', 'duoc tang': 'gifted',
  'lai': 'interest', 'tien lai': 'interest', 'interest': 'interest',
  'hoan tien': 'cashback', 'cashback': 'cashback',
  'ban do': 'selling',
  'thu khac': 'other_income', 'thu nhap khac': 'other_income',
};

const OTHER: Record<'expense' | 'income', string> = { expense: 'other', income: 'other_income' };

const UNITS: Record<string, number> = { k: 1e3, nghin: 1e3, ngan: 1e3, tr: 1e6, trieu: 1e6, m: 1e6, ty: 1e9 };

/** Also the short forms people write in sheets: "45k", "1,5tr", "2 triệu". */
function parseShortAmount(text: string): number | null {
  const m = /^([-−]?[\d.,]+)\s*([a-z]+)$/.exec(normalizeText(text));
  if (m && UNITS[m[2]]) {
    const n = parseNumber(m[1]);
    return n === null ? null : n * UNITS[m[2]];
  }
  return parseNumber(text);
}

function typeFromText(text: string): TransactionType | null {
  const t = normalizeText(text);
  if (!t) return null;
  if (/^(chi|chi tieu|expense|out|debit|tien ra|-)$/.test(t)) return 'expense';
  if (/^(thu|thu nhap|income|in|credit|tien vao|\+)$/.test(t)) return 'income';
  if (/^(chuyen|chuyen tien|chuyen khoan|transfer)$/.test(t)) return 'transfer';
  return null;
}

/** Works out every row; nothing is changed until applyImport. */
export function planImport(data: AppData, rows: Cell[][], options: ImportOptions): ImportPlan {
  const { mapping } = options;
  const body = options.hasHeader ? rows.slice(1) : rows;
  const firstRow = options.hasHeader ? 2 : 1;
  const get = (row: Cell[], field: Field): Cell => {
    const i = mapping[field];
    return i === undefined ? '' : (row[i] ?? '');
  };
  const text = (row: Cell[], field: Field) => String(get(row, field)).trim();
  const num = (row: Cell[], field: Field) => {
    const v = get(row, field);
    return typeof v === 'number' ? v : parseShortAmount(v);
  };

  const accounts = data.sources.filter((s) => s.kind !== 'person' && !s.archived);
  const findSource = (name: string) => {
    const n = normalizeText(name);
    return n ? accounts.find((s) => normalizeText(s.name) === n) : undefined;
  };
  // Without a type column, a sheet with minus signs uses them for spending.
  const anyNegative =
    mapping.type === undefined &&
    mapping.amount !== undefined &&
    body.some((r) => {
      const v = num(r, 'amount');
      return v !== null && v < 0;
    });

  const subcategories = [...data.subcategories];
  const newSubcategories: Subcategory[] = [];
  const categoryFor = (type: 'expense' | 'income', main: string, sub: string): string => {
    const ofType = (parentId: string) => findCategory(parentId) && categoriesFor(type).some((c) => c.id === parentId);
    const top = (name: string) => {
      const n = normalizeText(name);
      if (!n) return undefined;
      const byLabel = categoriesFor(type).find((c) => normalizeText(c.label) === n || c.id === n);
      const alias = CATEGORY_ALIASES[n];
      return byLabel?.id ?? (alias && ofType(alias) ? alias : undefined);
    };
    const subOf = (name: string, parentId?: string) => {
      const n = normalizeText(name);
      if (!n) return undefined;
      const named = (s: Subcategory) => {
        const label = normalizeText(s.label);
        // "Cà phê" or "Trà sữa" both mean "Cà phê/trà sữa".
        return label === n || label.split('/').some((part) => part.trim() === n);
      };
      return subcategories.find(
        (s) => !s.hidden && named(s) && (parentId ? s.parentId === parentId : ofType(s.parentId)),
      );
    };
    const parent = top(main);
    const named = sub ? subOf(sub, parent) : undefined;
    if (named) return named.id;
    if (parent && !sub) return parent;
    // "Cà phê" written in the category column: one of the subcategories.
    const asSub = !parent ? subOf(main) : undefined;
    if (asSub && !sub) return asSub.id;
    const label = (sub || (parent ? '' : main)).trim().slice(0, 40);
    if (!label) return parent ?? OTHER[type];
    // Unknown names become subcategories (under the matched category, or "Khác"), so nothing is lost.
    const parentId = parent ?? OTHER[type];
    const created: Subcategory = { id: newId(), parentId, label };
    subcategories.push(created);
    newSubcategories.push(created);
    return created.id;
  };

  const sourceAmount = (s: { sourceId: string; type: TransactionType; amount: number; date: string; note: string }) =>
    `${s.date}|${s.type}|${s.amount}|${s.sourceId}|${normalizeText(s.note)}`;
  const existing = new Set(data.transactions.map(sourceAmount));

  const plan: ImportPlan = {
    inputs: [],
    newSubcategories,
    skipped: [],
    duplicates: 0,
    overLimit: 0,
    unknownSources: [],
    counts: { expense: 0, income: 0, transfer: 0 },
  };
  const unknown = new Set<string>();
  const skip = (index: number, reason: string) => plan.skipped.push({ row: index + firstRow, reason });

  body.forEach((row, index) => {
    const date = parseDateCell(get(row, 'date'), options.dateOrder);
    if (!date) return skip(index, 'Ngày không đọc được');

    // The amount and, from it or the columns, the type.
    let amount: number | null = null;
    let type: TransactionType | null = typeFromText(text(row, 'type'));
    if (mapping.amount !== undefined) amount = num(row, 'amount');
    if (!amount && (mapping.expense !== undefined || mapping.income !== undefined)) {
      const spent = num(row, 'expense');
      const got = num(row, 'income');
      if (spent) {
        amount = spent;
        type ??= 'expense';
      } else if (got) {
        amount = got;
        type ??= 'income';
      }
    }
    if (!amount) return skip(index, 'Không có số tiền');
    if (!type) type = anyNegative ? (amount < 0 ? 'expense' : 'income') : 'expense';
    let vnd = Math.round(Math.abs(amount));
    if (vnd <= 0 || vnd > MAX_AMOUNT) return skip(index, 'Số tiền không hợp lệ');

    // Accounts.
    const sourceName = text(row, 'source');
    const source = sourceName ? findSource(sourceName) : undefined;
    if (sourceName && !source) unknown.add(sourceName);
    const sourceId = source?.id ?? options.defaultSourceId;
    const note = text(row, 'note');

    let input: TransactionInput;
    if (type === 'transfer') {
      const to = findSource(text(row, 'toSource'));
      if (!to || to.id === sourceId) return skip(index, 'Chuyển tiền thiếu tài khoản nhận');
      input = { type, amount: vnd, date, categoryId: '', sourceId, toSourceId: to.id, note };
    } else {
      const categoryId = categoryFor(type, text(row, 'category'), text(row, 'subcategory'));
      const eventName = normalizeText(text(row, 'event'));
      const event = eventName ? data.events.find((e) => normalizeText(e.name) === eventName) : undefined;
      const currency = text(row, 'currency').toUpperCase();
      const foreignAmount = num(row, 'foreignAmount');
      const rate = num(row, 'rate');
      const foreign =
        isCurrency(currency) && foreignAmount && rate && rate > 0
          ? { currency, amount: Math.abs(foreignAmount), rate }
          : undefined;
      if (foreign) vnd = toVND(foreign.amount, foreign.rate);
      input = {
        type,
        amount: vnd,
        date,
        categoryId,
        sourceId,
        note,
        ...(type === 'expense' && event ? { eventId: event.id } : {}),
        ...(foreign ? { foreign } : {}),
      };
    }

    if (existing.has(sourceAmount(input))) {
      plan.duplicates++;
      return;
    }
    if (plan.inputs.length >= MAX_IMPORT_ROWS) {
      plan.overLimit++;
      return;
    }
    plan.inputs.push({ ...input, id: newId() });
    plan.counts[type]++;
    if (!plan.from || date < plan.from) plan.from = date;
    if (!plan.to || date > plan.to) plan.to = date;
  });

  // Only subcategories some kept row still uses.
  const used = new Set(plan.inputs.map((t) => t.categoryId));
  plan.newSubcategories = newSubcategories.filter((s) => used.has(s.id));
  plan.unknownSources = [...unknown];
  return plan;
}

/**
 * Adds the planned rows. With keepBalances, each account's starting balance is moved by the
 * opposite of what the rows add up to, so today's balances stay as they are (old history).
 */
export function applyImport(data: AppData, plan: ImportPlan, keepBalances: boolean): AppData {
  const withSubs = { ...data, subcategories: [...data.subcategories, ...plan.newSubcategories] };
  const added = importTransactions(withSubs, plan.inputs);
  if (!keepBalances) return added;
  const delta = new Map<string, number>();
  const move = (id: string | undefined, by: number) => id && delta.set(id, (delta.get(id) ?? 0) + by);
  for (const t of plan.inputs) {
    if (t.type === 'expense') move(t.sourceId, -t.amount);
    else if (t.type === 'income') move(t.sourceId, t.amount);
    else {
      move(t.sourceId, -t.amount);
      move(t.toSourceId, t.amount);
    }
  }
  return {
    ...added,
    sources: added.sources.map((s) => (delta.get(s.id) ? { ...s, openingBalance: s.openingBalance - delta.get(s.id)! } : s)),
  };
}

