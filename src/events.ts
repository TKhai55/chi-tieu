import { MAX_AMOUNT } from './amount';
import { parentCategoryId } from './categories';
import { parseISODate } from './dates';
import { ValidationError } from './errors';
import { newId } from './id';
import type { AppData, SpendingEvent, Transaction } from './types';

export type EventInput = Omit<SpendingEvent, 'id' | 'closed'>;

function validate(input: EventInput): EventInput {
  const name = input.name.trim();
  if (!name) throw new ValidationError('Tên sự kiện không được để trống.');
  if (!parseISODate(input.startDate)) throw new ValidationError('Ngày bắt đầu không hợp lệ.');
  if (input.endDate && (!parseISODate(input.endDate) || input.endDate < input.startDate)) {
    throw new ValidationError('Ngày kết thúc phải sau ngày bắt đầu.');
  }
  if (input.budget !== undefined && (!Number.isInteger(input.budget) || input.budget < 0 || input.budget > MAX_AMOUNT)) {
    throw new ValidationError('Budget sự kiện không hợp lệ.');
  }
  return {
    name,
    startDate: input.startDate,
    ...(input.endDate ? { endDate: input.endDate } : {}),
    ...(input.budget ? { budget: input.budget } : {}),
  };
}

export function addEvent(data: AppData, input: EventInput, id: string = newId()): AppData {
  return { ...data, events: [...data.events, { ...validate(input), id }] };
}

export function updateEvent(data: AppData, id: string, input: EventInput): AppData {
  const valid = validate(input);
  return {
    ...data,
    events: data.events.map((e) => (e.id === id ? { id, ...valid, ...(e.closed ? { closed: true } : {}) } : e)),
  };
}

export function setEventClosed(data: AppData, id: string, closed: boolean): AppData {
  return { ...data, events: data.events.map((e) => (e.id === id ? { ...e, closed } : e)) };
}

/** Deletes an event; its transactions stay, just untagged. */
export function removeEvent(data: AppData, id: string): AppData {
  return {
    ...data,
    events: data.events.filter((e) => e.id !== id),
    transactions: data.transactions.map((t) => {
      if (t.eventId !== id) return t;
      const { eventId: _id, ...rest } = t;
      return rest;
    }),
  };
}

/** Events open on a date (not closed, started, not ended): new spending that day defaults to them. */
export function activeEvents(data: AppData, date: string): SpendingEvent[] {
  return data.events.filter((e) => !e.closed && e.startDate <= date && (!e.endDate || e.endDate >= date));
}

export interface EventSummary {
  event: SpendingEvent;
  spent: number;
  /** Per top-level category, largest first. */
  byCategory: { categoryId: string; amount: number }[];
  transactions: Transaction[];
}

export function eventSummary(data: AppData, event: SpendingEvent): EventSummary {
  const transactions = data.transactions.filter((t) => t.eventId === event.id && t.type === 'expense');
  const totals = new Map<string, number>();
  for (const t of transactions) {
    const parent = parentCategoryId(data, t.categoryId);
    totals.set(parent, (totals.get(parent) ?? 0) + t.amount);
  }
  return {
    event,
    spent: transactions.reduce((sum, t) => sum + t.amount, 0),
    byCategory: [...totals.entries()]
      .map(([categoryId, amount]) => ({ categoryId, amount }))
      .sort((a, b) => b.amount - a.amount),
    transactions,
  };
}
