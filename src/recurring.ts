import { categoryLabel } from './categories';
import { parseISODate } from './dates';
import { ValidationError } from './errors';
import { newId } from './id';
import { addDays } from './periods';
import { addTransaction, type TransactionInput } from './transactions';
import type { AppData, RecurrenceSchedule, RecurringRule, Transaction } from './types';

export type RuleInput = Omit<RecurringRule, 'id' | 'skipped' | 'label'> & { label?: string };

const WEEKDAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
/** How far back unrecorded due dates are still offered (older ones are assumed handled). */
const DUE_LOOKBACK_DAYS = 45;

/** `startDate` names the month of a yearly item ("Ngày 02/12 hằng năm"). */
export function describeSchedule(s: RecurrenceSchedule, startDate?: string): string {
  if (s.kind === 'weekly') return `${WEEKDAYS[s.weekday]} hằng tuần`;
  if (s.everyMonths === 12 && startDate) return `Ngày ${pad(s.day)}/${startDate.slice(5, 7)} hằng năm`;
  const every = s.everyMonths === 1 ? 'hằng tháng' : s.everyMonths === 12 ? 'hằng năm' : `mỗi ${s.everyMonths} tháng`;
  return `Ngày ${s.day} ${every}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** `month` may run past 11 (counting months from a start): it rolls into the next years. */
function monthlyDate(year: number, month: number, day: number): string {
  const first = new Date(year, month, 1);
  const y = first.getFullYear();
  const m = first.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  return `${y}-${pad(m + 1)}-${pad(Math.min(day, last))}`;
}

/** Due dates of a rule between two dates (inclusive), never before its start. */
export function occurrences(rule: RecurringRule, from: string, to: string): string[] {
  const start = from > rule.startDate ? from : rule.startDate;
  if (to < start) return [];
  const dates: string[] = [];
  const s = rule.schedule;
  if (s.kind === 'weekly') {
    let d = start;
    while (parseISODate(d)!.getDay() !== s.weekday) d = addDays(d, 1);
    for (; d <= to; d = addDays(d, 7)) dates.push(d);
    return dates;
  }
  // Monthly: count months from the start month so "every 3 months" keeps its rhythm.
  const anchor = parseISODate(rule.startDate)!;
  for (let k = 0; k < 1200; k += s.everyMonths) {
    const d = monthlyDate(anchor.getFullYear(), anchor.getMonth() + k, s.day);
    if (d > to) break;
    if (d >= start) dates.push(d);
  }
  return dates;
}

/** Due dates already recorded or skipped. */
function handled(data: AppData, rule: RecurringRule): Set<string> {
  const dates = new Set(rule.skipped);
  for (const t of data.transactions) if (t.recurringId === rule.id && t.recurringDate) dates.add(t.recurringDate);
  return dates;
}

export interface Occurrence {
  rule: RecurringRule;
  date: string;
}

/** Unrecorded, unskipped due dates of active rules between two dates, oldest first. */
export function openOccurrences(data: AppData, from: string, to: string): Occurrence[] {
  const result: Occurrence[] = [];
  for (const rule of data.recurring) {
    if (rule.paused) continue;
    const done = handled(data, rule);
    for (const date of occurrences(rule, from, to)) if (!done.has(date)) result.push({ rule, date });
  }
  return result.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** What is due up to today (recent past included), since tracking began. */
export function dueOccurrences(data: AppData, today: string): Occurrence[] {
  const lookback = addDays(today, -DUE_LOOKBACK_DAYS);
  const tracking = data.settings.trackingStart ?? lookback;
  return openOccurrences(data, tracking > lookback ? tracking : lookback, today);
}

export function nextOccurrence(rule: RecurringRule, after: string): string | null {
  return occurrences(rule, after, addDays(after, 400))[0] ?? null;
}

/** The transaction for one due date; `amount` overrides an estimated rule's amount. */
export function occurrenceInput(o: Occurrence, amount?: number): TransactionInput {
  const r = o.rule;
  return {
    type: r.type,
    amount: amount ?? r.amount,
    date: o.date,
    categoryId: r.categoryId,
    sourceId: r.sourceId,
    ...(r.type === 'transfer' ? { toSourceId: r.toSourceId } : {}),
    note: r.note || r.label,
  };
}

/** Records a due date (with any edits from the form) and links it to its rule. */
export function recordOccurrence(
  data: AppData,
  ruleId: string,
  date: string,
  input: TransactionInput,
  id: string = newId(),
): AppData {
  const next = addTransaction(data, input, id);
  return {
    ...next,
    transactions: next.transactions.map((t) => (t.id === id ? { ...t, recurringId: ruleId, recurringDate: date } : t)),
  };
}

export function skipOccurrence(data: AppData, ruleId: string, date: string): AppData {
  return {
    ...data,
    recurring: data.recurring.map((r) =>
      r.id === ruleId && !r.skipped.includes(date) ? { ...r, skipped: [...r.skipped, date] } : r,
    ),
  };
}

function validate(data: AppData, input: RuleInput): Omit<RecurringRule, 'id' | 'skipped'> {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new ValidationError('Số tiền phải lớn hơn 0.');
  if (!parseISODate(input.startDate)) throw new ValidationError('Ngày bắt đầu không hợp lệ.');
  const s = input.schedule;
  if (s.kind === 'monthly' && !(s.day >= 1 && s.day <= 31 && [1, 2, 3, 6, 12].includes(s.everyMonths))) {
    throw new ValidationError('Lịch lặp không hợp lệ.');
  }
  if (s.kind === 'weekly' && !(s.weekday >= 0 && s.weekday <= 6)) throw new ValidationError('Lịch lặp không hợp lệ.');
  // Same checks as a real transaction (category for the type, accounts…).
  addTransaction(data, { ...occurrenceInput({ rule: { ...input, id: '', skipped: [], label: '' }, date: input.startDate }) }, 'probe');
  const label =
    input.label?.trim() || (input.type === 'transfer' ? 'Chuyển tiền' : categoryLabel(data, input.categoryId));
  const rule = { ...input, label, note: input.note.trim() };
  if (rule.type !== 'transfer') delete rule.toSourceId;
  return rule;
}

export function addRule(data: AppData, input: RuleInput, id: string = newId()): AppData {
  return { ...data, recurring: [...data.recurring, { ...validate(data, input), id, skipped: [] }] };
}

export function updateRule(data: AppData, id: string, input: RuleInput): AppData {
  const current = data.recurring.find((r) => r.id === id);
  if (!current) throw new ValidationError('Không tìm thấy khoản định kỳ.');
  const valid = validate(data, input);
  return { ...data, recurring: data.recurring.map((r) => (r.id === id ? { ...current, ...valid } : r)) };
}

export function setRulePaused(data: AppData, id: string, paused: boolean): AppData {
  return { ...data, recurring: data.recurring.map((r) => (r.id === id ? { ...r, paused } : r)) };
}

/** Removes a rule; transactions already recorded from it stay as normal transactions. */
export function removeRule(data: AppData, id: string): AppData {
  return {
    ...data,
    recurring: data.recurring.filter((r) => r.id !== id),
    transactions: data.transactions.map((t) => {
      if (t.recurringId !== id) return t;
      const { recurringId: _id, recurringDate: _date, ...rest } = t;
      return rest;
    }),
  };
}

/**
 * Makes a transaction repeat monthly on its day of month (yearly on its date, or weekly on
 * its weekday), starting from it: it becomes the first recorded due date.
 */
export function ruleFromTransaction(
  data: AppData,
  t: Transaction,
  kind: 'monthly' | 'weekly' | 'yearly' = 'monthly',
  id: string = newId(),
): AppData {
  const date = parseISODate(t.date)!;
  const schedule: RecurrenceSchedule =
    kind === 'weekly'
      ? { kind, weekday: date.getDay() }
      : { kind: 'monthly', day: date.getDate(), everyMonths: kind === 'yearly' ? 12 : 1 };
  const withRule = addRule(
    data,
    {
      type: t.type,
      amount: t.amount,
      estimated: false,
      categoryId: t.categoryId,
      sourceId: t.sourceId,
      ...(t.type === 'transfer' ? { toSourceId: t.toSourceId } : {}),
      note: t.note,
      schedule,
      startDate: t.date,
    },
    id,
  );
  return {
    ...withRule,
    transactions: withRule.transactions.map((x) => (x.id === t.id ? { ...x, recurringId: id, recurringDate: t.date } : x)),
  };
}
