import { mondayOf } from './budget';
import { parseISODate, todayISO, toISODate } from './dates';
import { filterTransactions, sumByType } from './filters';
import { addDays, daysBetween, formatPeriod, periodOf, shiftKey, shiftPeriod } from './periods';
import type { AppData, Settings } from './types';

/** How the transaction list and the stats are cut in time. */
export type RangeKind = 'period' | 'week' | 'month' | 'year' | 'custom' | 'all';

export interface RangeState {
  kind: RangeKind;
  /** Any date inside the range being shown (unused for custom and all). */
  anchor: string;
  /** Custom ranges only. */
  start?: string;
  end?: string;
}

export interface DateRange {
  /** Stable id of this range, used as a file name part and to match chart columns. */
  key: string;
  start: string;
  end: string;
}

export const RANGE_KINDS: { id: RangeKind; label: string }[] = [
  { id: 'period', label: 'Kỳ lương' },
  { id: 'week', label: 'Tuần' },
  { id: 'month', label: 'Tháng' },
  { id: 'year', label: 'Năm' },
  { id: 'custom', label: 'Tuỳ chọn' },
  { id: 'all', label: 'Tất cả' },
];

function monthRange(monthKey: string): DateRange {
  return { key: monthKey, start: `${monthKey}-01`, end: addDays(`${shiftKey(monthKey, 1)}-01`, -1) };
}

/** The dates a state covers; null for "all". */
export function resolveRange(settings: Settings, state: RangeState): DateRange | null {
  const a = state.anchor;
  switch (state.kind) {
    case 'period':
      return periodOf(settings, a);
    case 'week': {
      const monday = mondayOf(a);
      return { key: `w${monday}`, start: monday, end: addDays(monday, 6) };
    }
    case 'month':
      return monthRange(a.slice(0, 7));
    case 'year':
      return { key: a.slice(0, 4), start: `${a.slice(0, 4)}-01-01`, end: `${a.slice(0, 4)}-12-31` };
    case 'custom': {
      const start = state.start ?? a;
      const end = state.end && state.end >= start ? state.end : start;
      return { key: `${start}_${end}`, start, end };
    }
    default:
      return null;
  }
}

/** Whether ‹ › make sense (not for a custom range or everything). */
export function canShift(state: RangeState): boolean {
  return state.kind !== 'custom' && state.kind !== 'all';
}

/** The range `delta` steps before (negative) or after. */
export function shiftRange(settings: Settings, state: RangeState, delta: number): RangeState {
  const a = state.anchor;
  switch (state.kind) {
    case 'period':
      return { ...state, anchor: shiftPeriod(settings, periodOf(settings, a), delta).start };
    case 'week':
      return { ...state, anchor: addDays(mondayOf(a), delta * 7) };
    case 'month':
      return { ...state, anchor: `${shiftKey(a.slice(0, 7), delta)}-01` };
    case 'year':
      return { ...state, anchor: `${Number(a.slice(0, 4)) + delta}-01-01` };
    default:
      return state;
  }
}

/** The range just before, of the same kind (a custom range: the same number of days). */
export function previousRange(settings: Settings, state: RangeState): DateRange | null {
  if (state.kind === 'all') return null;
  if (state.kind === 'custom') {
    const current = resolveRange(settings, state)!;
    const days = daysBetween(current.start, current.end) + 1;
    const end = addDays(current.start, -1);
    const start = addDays(end, -(days - 1));
    return { key: `${start}_${end}`, start, end };
  }
  return resolveRange(settings, shiftRange(settings, state, -1));
}

const PREVIOUS_LABEL: Record<RangeKind, string> = {
  period: 'kỳ trước',
  week: 'tuần trước',
  month: 'tháng trước',
  year: 'năm trước',
  custom: 'khoảng trước đó',
  all: '',
};

export function previousLabel(kind: RangeKind): string {
  return PREVIOUS_LABEL[kind];
}

/** Small caption ("Tháng này") and the range itself ("Tháng 12/2026"). */
export function rangeLabels(settings: Settings, state: RangeState, today: string): { caption: string; label: string } {
  const range = resolveRange(settings, state);
  const current = resolveRange(settings, { ...state, anchor: today });
  const isCurrent = !!range && !!current && range.key === current.key;
  switch (state.kind) {
    case 'period':
      return { caption: isCurrent ? 'Kỳ lương hiện tại' : 'Kỳ lương', label: formatPeriod(range!) };
    case 'week':
      return { caption: isCurrent ? 'Tuần này' : 'Tuần', label: formatPeriod(range!) };
    case 'month':
      return { caption: isCurrent ? 'Tháng này' : 'Tháng', label: `Tháng ${Number(range!.start.slice(5, 7))}/${range!.start.slice(0, 4)}` };
    case 'year':
      return { caption: isCurrent ? 'Năm nay' : 'Năm', label: `Năm ${range!.key}` };
    case 'custom':
      return { caption: 'Tuỳ chọn', label: formatPeriod(range!) };
    default:
      return { caption: 'Tất cả', label: 'Mọi giao dịch' };
  }
}

export interface RangeTotals extends DateRange {
  /** Short column label: "Th6", "30/11". */
  label: string;
  income: number;
  expense: number;
}

const HISTORY_LENGTH = 6;

/**
 * Columns for the history chart: the last six periods, weeks or months up to the one shown,
 * or the twelve months of the year shown. None for a custom range or everything.
 */
export function rangeHistory(data: AppData, state: RangeState): RangeTotals[] {
  const s = data.settings;
  let ranges: { range: DateRange; label: string }[];
  if (state.kind === 'year') {
    const year = state.anchor.slice(0, 4);
    ranges = Array.from({ length: 12 }, (_, i) => {
      const range = monthRange(`${year}-${String(i + 1).padStart(2, '0')}`);
      return { range, label: `Th${i + 1}` };
    });
  } else if (canShift(state)) {
    ranges = Array.from({ length: HISTORY_LENGTH }, (_, i) => {
      const range = resolveRange(s, shiftRange(s, state, i - (HISTORY_LENGTH - 1)))!;
      const label =
        state.kind === 'week' ? `${range.start.slice(8)}/${range.start.slice(5, 7)}` : `Th${Number(range.start.slice(5, 7))}`;
      return { range, label };
    });
  } else {
    return [];
  }
  return ranges.map(({ range, label }) => ({
    ...range,
    label,
    ...sumByType(filterTransactions(data, { range: { start: range.start, end: range.end } })),
  }));
}

/** Quick custom ranges. */
export function lastMonthsRange(today: string, months: number): RangeState {
  const d = parseISODate(today)!;
  // Same day `months` back, clamped to that month's length (31/05 → 28/02), then the day after.
  const lastDay = new Date(d.getFullYear(), d.getMonth() - months + 1, 0).getDate();
  const back = new Date(d.getFullYear(), d.getMonth() - months, Math.min(d.getDate(), lastDay));
  return { kind: 'custom', anchor: today, start: addDays(toISODate(back), 1), end: today };
}

export function yearToDateRange(today: string): RangeState {
  return { kind: 'custom', anchor: today, start: `${today.slice(0, 4)}-01-01`, end: today };
}

// ---------- Remembered choice (per device, per page) ----------

/** The kind last chosen on this page (a custom range with its dates), anchored on today. */
export function readRangeKind(key: string, fallback: RangeKind = 'period'): RangeState {
  const today = todayISO();
  let saved: Partial<RangeState> = {};
  try {
    const raw = window.localStorage.getItem(key);
    // Older saves stored just "week" / "period".
    saved = raw === 'week' || raw === 'period' ? { kind: raw } : JSON.parse(raw ?? '{}');
  } catch {
    // Unreadable or no storage: the default.
  }
  if (!saved.kind || !RANGE_KINDS.some((k) => k.id === saved.kind)) return { kind: fallback, anchor: today };
  if (saved.kind === 'custom') {
    return saved.start && saved.end
      ? { kind: 'custom', anchor: today, start: saved.start, end: saved.end }
      : { kind: fallback, anchor: today };
  }
  return { kind: saved.kind, anchor: today };
}

export function saveRangeKind(key: string, state: RangeState): void {
  try {
    const { kind, start, end } = state;
    window.localStorage.setItem(key, JSON.stringify(kind === 'custom' ? { kind, start, end } : { kind }));
  } catch {
    // Storage unavailable: the choice just isn't remembered.
  }
}
