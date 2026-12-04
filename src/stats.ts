import { budgetGroupOf } from './budgetGroups';
import { parentCategoryId } from './categories';
import { filterTransactions } from './filters';
import { daysBetween, type Period } from './periods';
import type { AppData, Transaction } from './types';

export interface Slice {
  /** Top-level category id, or for a drill-down the subcategory id (parent id = "Chung"). */
  id: string;
  amount: number;
  /** 0–1 share of the total. */
  share: number;
}

function toSlices(totals: Map<string, number>): Slice[] {
  const total = [...totals.values()].reduce((a, b) => a + b, 0);
  return [...totals.entries()]
    .map(([id, amount]) => ({ id, amount, share: total > 0 ? amount / total : 0 }))
    .sort((a, b) => b.amount - a.amount);
}

/** Totals per top-level category for one transaction type, largest first. */
export function breakdownByParent(
  data: AppData,
  transactions: Transaction[],
  type: 'expense' | 'income',
): Slice[] {
  const totals = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== type) continue;
    const id = parentCategoryId(data, t.categoryId);
    totals.set(id, (totals.get(id) ?? 0) + t.amount);
  }
  return toSlices(totals);
}

/** Totals per subcategory inside one top-level category; untagged ones keep the parent id. */
export function breakdownByChild(
  data: AppData,
  transactions: Transaction[],
  parentId: string,
): Slice[] {
  const totals = new Map<string, number>();
  for (const t of transactions) {
    if (t.type === 'transfer' || parentCategoryId(data, t.categoryId) !== parentId) continue;
    totals.set(t.categoryId, (totals.get(t.categoryId) ?? 0) + t.amount);
  }
  return toSlices(totals);
}

/** Relative change from previous to current, or null when there is no base to compare. */
export function relativeChange(current: number, previous: number): number | null {
  return previous > 0 ? (current - previous) / previous : null;
}

export interface Forecast {
  spent: number;
  /** Average flexible spending per day so far. */
  dailyPace: number;
  daysElapsed: number;
  daysLeft: number;
  /** Spent so far plus the flexible pace for the remaining days. */
  projected: number;
}

const MIN_DAYS_FOR_FORECAST = 3;

/**
 * Projects the period's spending if day-to-day (flexible) spending keeps its pace.
 * Fixed costs and off-budget one-offs are counted once, not extrapolated.
 * Only for the period containing `today`, and only after a few days of data.
 */
export function forecastPeriod(data: AppData, period: Period, today: string): Forecast | null {
  if (today < period.start || today > period.end) return null;
  // Count only days with records, so a first period started mid-way isn't diluted.
  const tracking = data.settings.trackingStart;
  const from = tracking && tracking > period.start ? tracking : period.start;
  if (from > today) return null;
  const daysElapsed = daysBetween(from, today) + 1;
  if (daysElapsed < MIN_DAYS_FOR_FORECAST) return null;
  const daysLeft = daysBetween(today, period.end);

  const soFar = filterTransactions(data, {
    range: { start: period.start, end: today },
    type: 'expense',
  });
  const spent = soFar.reduce((sum, t) => sum + t.amount, 0);
  const flexible = soFar
    .filter((t) => budgetGroupOf(data, t.categoryId) === 'flexible')
    .reduce((sum, t) => sum + t.amount, 0);
  const dailyPace = flexible / daysElapsed;
  return {
    spent,
    dailyPace,
    daysElapsed,
    daysLeft,
    projected: Math.round(spent + dailyPace * daysLeft),
  };
}
