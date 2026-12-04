import { netSaved, totals } from './balances';
import { filterTransactions, sumByType } from './filters';
import { daysBetween, periodOf, shiftPeriod, type Period } from './periods';
import { breakdownByParent, type Slice } from './stats';
import type { AppData } from './types';

/** The summary of the period that just ended shows for this many days of the new one. */
export const SUMMARY_DAYS = 7;

export interface PeriodSummary {
  period: Period;
  /** First tracked day when tracking began inside the period, else null. */
  trackedFrom: string | null;
  income: number;
  expense: number;
  /** Moved into savings minus taken out. */
  saved: number;
  /** Spendable money left on the period's last day (negative = overspent). */
  leftover: number;
  /** Largest expense categories, at most three. */
  top: Slice[];
  /** Spending of the period before, when both were tracked in full and it has any. */
  previousExpense: number | null;
}

/** What the period that just ended came to, during the first days of the next one. */
export function periodSummary(data: AppData, today: string): PeriodSummary | null {
  const current = periodOf(data.settings, today);
  if (daysBetween(current.start, today) >= SUMMARY_DAYS) return null;
  const period = shiftPeriod(data.settings, current, -1);
  const tracking = data.settings.trackingStart;
  if (tracking && tracking > period.end) return null;
  const inPeriod = filterTransactions(data, { range: { start: period.start, end: period.end } });
  if (inPeriod.length === 0) return null;

  const before = shiftPeriod(data.settings, period, -1);
  const inBefore = filterTransactions(data, { range: { start: before.start, end: before.end } });
  const asOfEnd = { ...data, transactions: data.transactions.filter((t) => t.date <= period.end) };
  const trackedFrom = tracking && tracking > period.start ? tracking : null;
  return {
    period,
    trackedFrom,
    ...sumByType(inPeriod),
    saved: netSaved(data, inPeriod),
    leftover: totals(asOfEnd).spendable,
    top: breakdownByParent(data, inPeriod, 'expense').slice(0, 3),
    // A partly tracked period would compare a few days against a whole one.
    previousExpense:
      !trackedFrom && !(tracking && tracking > before.start) && inBefore.some((t) => t.type === 'expense')
        ? sumByType(inBefore).expense
        : null,
  };
}
