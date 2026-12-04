import { parentCategoryId } from './categories';
import { parseISODate } from './dates';
import { addDays, daysBetween, nominalStart, periodOf, shiftKey } from './periods';
import type { AppData, Transaction } from './types';

/** Fixed-date public holidays in Vietnam (MM-DD). */
const FIXED_HOLIDAYS = ['01-01', '04-30', '05-01', '09-02'];

/** Lunar New Year's day (mùng 1 Tết) by year. Extend when the list runs out. */
const TET: Record<number, string> = {
  2026: '2026-02-17',
  2027: '2027-02-06',
  2028: '2028-01-26',
  2029: '2029-02-13',
  2030: '2030-02-03',
};

/** Typical Tết break: from 2 days before mùng 1 to mùng 5. */
const TET_BEFORE = 2;
const TET_AFTER = 4;

export function holidayName(date: string): string | null {
  if (FIXED_HOLIDAYS.includes(date.slice(5))) return 'ngày lễ';
  // Tết always falls between 21/1 and 20/2, so only the same year's Tết can matter.
  const tet = TET[Number(date.slice(0, 4))];
  if (tet) {
    const offset = daysBetween(tet, date);
    if (offset >= -TET_BEFORE && offset <= TET_AFTER) return 'Tết';
  }
  return null;
}

export function isWeekend(date: string): boolean {
  const day = parseISODate(date)!.getDay();
  return day === 0 || day === 6;
}

function isDayOff(date: string): boolean {
  return isWeekend(date) || holidayName(date) !== null;
}

export interface Payday {
  /** The usual salary day for this period (e.g. the 10th). */
  nominal: string;
  /** When the money is expected, after moving off weekends and holidays. */
  expected: string;
  /** Why it moved, for the reminder text; null when it didn't. */
  reason: string | null;
}

const WEEKDAY = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

/** Payday that starts the period `key`, shifted off weekends/holidays as configured. */
export function expectedPayday(data: AppData, key: string): Payday {
  const nominal = nominalStart(key, data.settings.periodStartDay);
  const shift = data.settings.paydayShift;
  if (shift === 'none' || !isDayOff(nominal)) return { nominal, expected: nominal, reason: null };
  const reason = holidayName(nominal) ?? WEEKDAY[parseISODate(nominal)!.getDay()];
  const step = shift === 'before' ? -1 : 1;
  let expected = nominal;
  // Bounded: Tết is the longest run of days off.
  for (let i = 0; i < 15 && isDayOff(expected); i++) expected = addDays(expected, step);
  return { nominal, expected, reason };
}

function isSalary(data: AppData, t: Transaction): boolean {
  return t.type === 'income' && parentCategoryId(data, t.categoryId) === 'salary';
}

/** Start reminding this many days before the expected payday. */
export const REMIND_BEFORE_DAYS = 2;
/** Keep reminding this many days after the usual payday if nothing was entered. */
export const REMIND_AFTER_DAYS = 3;
/** A salary entered within this many days before payday counts as "already received". */
const EARLY_WINDOW_DAYS = 12;

export interface SalaryReminder {
  payday: Payday;
  /** true once the expected day has come. */
  due: boolean;
}

/**
 * Whether to nudge the user to enter their salary today: from a couple of days before the
 * expected payday until a few days after the usual one, unless a salary was already entered
 * around then (early, on time or late).
 */
export function salaryReminder(data: AppData, today: string): SalaryReminder | null {
  const current = periodOf(data.settings, today);
  for (const key of [shiftKey(current.key, 1), current.key]) {
    const payday = expectedPayday(data, key);
    const from = addDays(payday.expected, -REMIND_BEFORE_DAYS);
    const until = addDays(payday.nominal > payday.expected ? payday.nominal : payday.expected, REMIND_AFTER_DAYS);
    if (today < from || today > until) continue;
    const windowStart = addDays(payday.expected, -EARLY_WINDOW_DAYS);
    const received = data.transactions.some(
      (t) => isSalary(data, t) && t.date >= windowStart && t.date <= until,
    );
    if (received) return null;
    // Nothing to remind about before the user started tracking.
    if (data.settings.trackingStart && until < data.settings.trackingStart) return null;
    return { payday, due: today >= payday.expected };
  }
  return null;
}

/** Last salary entered, to prefill the amount and account. */
export function lastSalary(data: AppData): Transaction | null {
  for (let i = data.transactions.length - 1; i >= 0; i--) {
    if (isSalary(data, data.transactions[i])) return data.transactions[i];
  }
  return null;
}

export function formatWeekdayDate(iso: string): string {
  const d = parseISODate(iso)!;
  return `${WEEKDAY[d.getDay()]} ${iso.slice(8)}/${iso.slice(5, 7)}`;
}
