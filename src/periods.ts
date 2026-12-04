import { parseISODate, toISODate } from './dates';
import { ValidationError } from './errors';
import type { Settings } from './types';

/**
 * A spending period runs from one salary day to the day before the next. It is keyed by the
 * month its nominal start falls in: with start day 10, "2026-11" is 10/11 – 09/12.
 */
export interface Period {
  key: string;
  /** YYYY-MM-DD, inclusive. */
  start: string;
  /** YYYY-MM-DD, inclusive. */
  end: string;
}

export function addDays(iso: string, days: number): string {
  const date = parseISODate(iso)!;
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = parseISODate(fromIso)!;
  const to = parseISODate(toIso)!;
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

function keyOf(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function shiftKey(key: string, delta: number): string {
  const [year, month] = key.split('-').map(Number);
  const index = year * 12 + (month - 1) + delta;
  return keyOf(Math.floor(index / 12), (index % 12) + 1);
}

/** Start day clamped to the month's length, so day 31 means "last day" in short months. */
export function nominalStart(key: string, startDay: number): string {
  const [year, month] = key.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  return `${key}-${String(Math.min(startDay, daysInMonth)).padStart(2, '0')}`;
}

export function periodStart(settings: Settings, key: string): string {
  return settings.periodStartOverrides[key] ?? nominalStart(key, settings.periodStartDay);
}

export function periodByKey(settings: Settings, key: string): Period {
  return {
    key,
    start: periodStart(settings, key),
    end: addDays(periodStart(settings, shiftKey(key, 1)), -1),
  };
}

export function periodOf(settings: Settings, date: string): Period {
  const dateKey = date.slice(0, 7);
  // An override can move a start into the neighbouring month, so look one month either side.
  for (const delta of [1, 0, -1, -2]) {
    const key = shiftKey(dateKey, delta);
    if (periodStart(settings, key) <= date) return periodByKey(settings, key);
  }
  return periodByKey(settings, shiftKey(dateKey, -1));
}

export function shiftPeriod(settings: Settings, period: Period, delta: number): Period {
  return periodByKey(settings, shiftKey(period.key, delta));
}

/** Moves (or with null, resets) the start of one period, keeping it between its neighbours. */
export function setPeriodStart(settings: Settings, key: string, date: string | null): Settings {
  const overrides = { ...settings.periodStartOverrides };
  if (date === null) {
    delete overrides[key];
    return { ...settings, periodStartOverrides: overrides };
  }
  if (!parseISODate(date)) throw new ValidationError('Ngày không hợp lệ.');
  const previousStart = periodStart(settings, shiftKey(key, -1));
  const nextStart = periodStart(settings, shiftKey(key, 1));
  if (date <= previousStart || date >= nextStart) {
    throw new ValidationError('Ngày bắt đầu phải nằm giữa kỳ trước và kỳ sau.');
  }
  if (date === nominalStart(key, settings.periodStartDay)) delete overrides[key];
  else overrides[key] = date;
  return { ...settings, periodStartOverrides: overrides };
}

export function setPeriodStartDay(settings: Settings, day: number): Settings {
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new ValidationError('Ngày bắt đầu kỳ phải từ 1 đến 31.');
  }
  return { ...settings, periodStartDay: day };
}

const EARLY_SALARY_WINDOW = 10;
const LATE_SALARY_WINDOW = 5;

/**
 * When salary arrives a few days before or after the usual day, suggest starting the
 * period on that date instead. Returns the period key and date, or null.
 */
export function salaryStartSuggestion(
  settings: Settings,
  date: string,
): { key: string; date: string } | null {
  const current = periodOf(settings, date);
  const nextKey = shiftKey(current.key, 1);
  const nextStart = periodStart(settings, nextKey);
  const early = daysBetween(date, nextStart);
  if (early > 0 && early <= EARLY_SALARY_WINDOW && !(nextKey in settings.periodStartOverrides)) {
    return { key: nextKey, date };
  }
  const late = daysBetween(current.start, date);
  if (late > 0 && late <= LATE_SALARY_WINDOW && !(current.key in settings.periodStartOverrides)) {
    return { key: current.key, date };
  }
  return null;
}

function dayMonth(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** "10/11 – 09/12/2026", or with both years when the period spans New Year. */
export function formatPeriod(period: Period): string {
  const startYear = period.start.slice(0, 4);
  const endYear = period.end.slice(0, 4);
  const start = startYear === endYear ? dayMonth(period.start) : `${dayMonth(period.start)}/${startYear}`;
  return `${start} – ${dayMonth(period.end)}/${endYear}`;
}
