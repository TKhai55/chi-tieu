import { netSaved } from './balances';
import { filterTransactions, sumByType } from './filters';
import { breakdownByParent, type Slice } from './stats';
import type { AppData, Transaction } from './types';

export interface MonthAmount {
  /** 1–12. */
  month: number;
  expense: number;
}

/** The year at a glance, for the Stats page's year view and the year-end card. */
export interface YearReview {
  year: string;
  /** Up to today when it is this year. */
  partial: boolean;
  income: number;
  expense: number;
  /** Share of income not spent; null without income. */
  keptShare: number | null;
  /** Net moved into savings / reserve accounts. */
  saved: number;
  /** Months counted for the average: from the first month with records to the last one. */
  months: number;
  monthlyExpense: number;
  topMonth: MonthAmount | null;
  /** Only among finished months, and only when there are two or more. */
  lowMonth: MonthAmount | null;
  topCategories: Slice[];
  biggest: Transaction | null;
  /** Income and expense records (transfers not counted). */
  count: number;
  daysRecorded: number;
  previous: { income: number; expense: number } | null;
}

const yearRange = (year: string) => ({ start: `${year}-01-01`, end: `${year}-12-31` });

/** Null when the year has no income or expense at all. */
export function yearReview(data: AppData, year: string, today: string): YearReview | null {
  const all = filterTransactions(data, { range: yearRange(year) });
  const records = all.filter((t) => t.type !== 'transfer');
  if (records.length === 0) return null;
  const { income, expense } = sumByType(all);

  const partial = today.slice(0, 4) === year;
  const thisMonth = Number(today.slice(5, 7));
  const firstMonth = Math.min(...records.map((t) => Number(t.date.slice(5, 7))));
  const lastMonth = partial ? Math.max(thisMonth, firstMonth) : 12;
  const byMonth = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, expense: 0 }));
  for (const t of records) if (t.type === 'expense') byMonth[Number(t.date.slice(5, 7)) - 1].expense += t.amount;
  const counted = byMonth.slice(firstMonth - 1, lastMonth);
  const finished = partial ? counted.filter((m) => m.month < thisMonth) : counted;
  const topMonth = counted.reduce<MonthAmount | null>((best, m) => (m.expense > (best?.expense ?? 0) ? m : best), null);
  const lowMonth =
    finished.length >= 2 ? finished.reduce((low, m) => (m.expense < low.expense ? m : low), finished[0]) : null;

  const expenses = records.filter((t) => t.type === 'expense');
  const biggest = expenses.reduce<Transaction | null>((big, t) => (t.amount > (big?.amount ?? 0) ? t : big), null);

  const before = filterTransactions(data, { range: yearRange(String(Number(year) - 1)) });
  const previous = before.some((t) => t.type !== 'transfer') ? sumByType(before) : null;

  return {
    year,
    partial,
    income,
    expense,
    keptShare: income > 0 ? (income - expense) / income : null,
    saved: netSaved(data, all),
    months: counted.length,
    monthlyExpense: Math.round(expense / counted.length),
    topMonth,
    lowMonth,
    topCategories: breakdownByParent(data, all, 'expense').slice(0, 3),
    biggest,
    count: records.length,
    daysRecorded: new Set(records.map((t) => t.date)).size,
    previous,
  };
}

/** The year worth a look back: this one in December, last year in January. */
export function reviewYear(today: string): string | null {
  const month = today.slice(5, 7);
  if (month === '12') return today.slice(0, 4);
  if (month === '01') return String(Number(today.slice(0, 4)) - 1);
  return null;
}
