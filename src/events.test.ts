import { describe, expect, it } from 'vitest';
import { ValidationError } from './errors';
import { activeEvents, addEvent, eventSummary, removeEvent, setEventClosed } from './events';
import { createDefaultData } from './storage';
import { addTransaction, updateTransaction, type TransactionInput } from './transactions';
import type { AppData } from './types';

function setup(): AppData {
  return addEvent(createDefaultData(), { name: 'Đà Lạt 12/2026', startDate: '2026-12-12', endDate: '2026-12-14', budget: 5_000_000 }, 'dl');
}

const spend = (data: AppData, categoryId: string, amount: number, eventId?: string, type: TransactionInput['type'] = 'expense') =>
  addTransaction(data, { type, amount, date: '2026-12-13', categoryId, sourceId: 'cash', note: '', eventId } as TransactionInput);

describe('events', () => {
  it('validates name and dates', () => {
    expect(() => addEvent(createDefaultData(), { name: ' ', startDate: '2026-12-12' })).toThrow(ValidationError);
    expect(() => addEvent(createDefaultData(), { name: 'x', startDate: '2026-12-12', endDate: '2026-12-01' })).toThrow(ValidationError);
  });

  it('is active within its dates until closed', () => {
    expect(activeEvents(setup(), '2026-12-11')).toEqual([]);
    expect(activeEvents(setup(), '2026-12-13').map((e) => e.id)).toEqual(['dl']);
    expect(activeEvents(setEventClosed(setup(), 'dl', true), '2026-12-13')).toEqual([]);
  });

  it('sums tagged expenses by category', () => {
    let data = spend(setup(), 'travel.hotel', 1_200_000, 'dl');
    data = spend(data, 'food.eating_out', 300_000, 'dl');
    data = spend(data, 'food.coffee', 50_000, 'dl');
    data = spend(data, 'food', 999_000); // not tagged
    const s = eventSummary(data, data.events[0]);
    expect(s.spent).toBe(1_550_000);
    expect(s.byCategory).toEqual([
      { categoryId: 'travel', amount: 1_200_000 },
      { categoryId: 'food', amount: 350_000 },
    ]);
  });

  it('keeps the tag through edits, drops it for unknown events and transfers', () => {
    let data = spend(setup(), 'food', 100_000, 'dl');
    const t = data.transactions[0];
    data = updateTransaction(data, t.id, { ...t, amount: 120_000 });
    expect(data.transactions[0].eventId).toBe('dl');
    expect(spend(setup(), 'food', 1, 'nope').transactions[0]).not.toHaveProperty('eventId');
    const transfer = addTransaction(setup(), { type: 'transfer', amount: 1, date: '2026-12-13', categoryId: '', sourceId: 'cash', toSourceId: 'bank', note: '', eventId: 'dl' });
    expect(transfer.transactions[0]).not.toHaveProperty('eventId');
  });

  it('removing an event untags its transactions', () => {
    const data = removeEvent(spend(setup(), 'food', 100_000, 'dl'), 'dl');
    expect(data.events).toEqual([]);
    expect(data.transactions[0]).not.toHaveProperty('eventId');
  });
});
