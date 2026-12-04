import { categoryLabel, findCategory, parentCategoryId } from './categories';
import type { AppData, Transaction, TransactionType } from './types';

export interface TransactionFilter {
  /** Inclusive YYYY-MM-DD range; omitted = all time. */
  range?: { start: string; end: string };
  type?: TransactionType;
  /** Top-level category; matches its subcategories too. */
  categoryId?: string;
  /** Matches either side of a transfer. */
  sourceId?: string;
  eventId?: string;
  query?: string;
}

/** Lowercase without Vietnamese diacritics, so "ca phe" finds "Cà phê". */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

function searchableWords(data: AppData, t: Transaction): string[] {
  const sourceName = (id?: string) => data.sources.find((s) => s.id === id)?.name ?? '';
  const parts = [t.note, sourceName(t.sourceId), sourceName(t.toSourceId), String(t.amount)];
  if (t.type === 'transfer') parts.push('chuyen tien');
  else {
    parts.push(categoryLabel(data, t.categoryId));
    parts.push(findCategory(parentCategoryId(data, t.categoryId))?.label ?? '');
    parts.push(data.events.find((e) => e.id === t.eventId)?.name ?? '');
  }
  return normalizeText(parts.join(' ')).split(/[^a-z0-9]+/).filter(Boolean);
}

export function filterTransactions(data: AppData, filter: TransactionFilter): Transaction[] {
  const words = normalizeText(filter.query ?? '')
    .split(/\s+/)
    .filter(Boolean)
    // "50.000" should find 50000.
    .map((w) => (/^[\d.,]+$/.test(w) ? w.replace(/[.,]/g, '') : w));

  return data.transactions.filter((t) => {
    if (filter.range && (t.date < filter.range.start || t.date > filter.range.end)) return false;
    if (filter.type && t.type !== filter.type) return false;
    if (filter.categoryId && parentCategoryId(data, t.categoryId) !== filter.categoryId) return false;
    if (filter.sourceId && t.sourceId !== filter.sourceId && t.toSourceId !== filter.sourceId) {
      return false;
    }
    if (filter.eventId && t.eventId !== filter.eventId) return false;
    if (words.length > 0) {
      // Each typed word must start some word of the transaction: "an uong" must not hit "Lương".
      const text = searchableWords(data, t);
      if (!words.every((w) => text.some((word) => word.startsWith(w)))) return false;
    }
    return true;
  });
}

/** Income and expense totals; transfers move money around and count as neither. */
export function sumByType(transactions: Transaction[]): { income: number; expense: number } {
  let income = 0;
  let expense = 0;
  for (const t of transactions) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') expense += t.amount;
  }
  return { income, expense };
}
