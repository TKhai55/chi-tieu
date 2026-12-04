import { describe, expect, it } from 'vitest';
import { balancePlan, setBudgetMode, setFixedEstimate } from './budget';
import { ValidationError } from './errors';
import {
  addRule,
  describeSchedule,
  dueOccurrences,
  nextOccurrence,
  occurrenceInput,
  occurrences,
  recordOccurrence,
  removeRule,
  ruleFromTransaction,
  setRulePaused,
  skipOccurrence,
  type RuleInput,
} from './recurring';
import { createDefaultData } from './storage';
import { addTransaction, updateTransaction } from './transactions';
import type { AppData, RecurringRule } from './types';

const internet: RuleInput = {
  type: 'expense',
  amount: 250_000,
  estimated: false,
  categoryId: 'bills.internet',
  sourceId: 'bank',
  note: '',
  schedule: { kind: 'monthly', day: 5, everyMonths: 1 },
  startDate: '2026-11-01',
};

function setup(): AppData {
  const data = createDefaultData();
  return addRule(
    { ...data, settings: { ...data.settings, trackingStart: '2026-11-28' } },
    internet,
    'r1',
  );
}

const rule = (data: AppData) => data.recurring[0];

describe('schedules', () => {
  const base = { ...internet, id: 'x', label: 'x', skipped: [] } as RecurringRule;

  it('clamps day 31 to short months', () => {
    const r = { ...base, schedule: { kind: 'monthly' as const, day: 31, everyMonths: 1 }, startDate: '2027-01-01' };
    expect(occurrences(r, '2027-01-01', '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('keeps an every-3-months rhythm from the start', () => {
    const r = { ...base, schedule: { kind: 'monthly' as const, day: 15, everyMonths: 3 }, startDate: '2026-01-15' };
    expect(occurrences(r, '2026-05-01', '2027-01-31')).toEqual(['2026-07-15', '2026-10-15', '2027-01-15']);
  });

  it('repeats weekly on a weekday', () => {
    const r = { ...base, schedule: { kind: 'weekly' as const, weekday: 1 }, startDate: '2026-11-25' };
    expect(occurrences(r, '2026-11-25', '2026-12-14')).toEqual(['2026-11-30', '2026-12-07', '2026-12-14']);
  });

  it('describes schedules and finds the next date', () => {
    expect(describeSchedule({ kind: 'monthly', day: 5, everyMonths: 1 })).toBe('Ngày 5 hằng tháng');
    expect(describeSchedule({ kind: 'monthly', day: 1, everyMonths: 12 })).toBe('Ngày 1 hằng năm');
    expect(describeSchedule({ kind: 'monthly', day: 2, everyMonths: 12 }, '2026-12-02')).toBe('Ngày 02/12 hằng năm');
    expect(describeSchedule({ kind: 'weekly', weekday: 0 })).toBe('Chủ nhật hằng tuần');
    expect(nextOccurrence(rule(setup()), '2026-12-06')).toBe('2027-01-05');
  });
});

describe('due dates', () => {
  it('lists unrecorded due dates since tracking began', () => {
    expect(dueOccurrences(setup(), '2026-12-04')).toEqual([]);
    expect(dueOccurrences(setup(), '2026-12-06').map((o) => o.date)).toEqual(['2026-12-05']);
  });

  it('stops listing a date once recorded (even after editing) or skipped', () => {
    const o = dueOccurrences(setup(), '2026-12-06')[0];
    let recorded = recordOccurrence(setup(), 'r1', o.date, occurrenceInput(o), 't1');
    expect(recorded.transactions[0]).toMatchObject({ recurringId: 'r1', recurringDate: '2026-12-05', amount: 250_000 });
    expect(dueOccurrences(recorded, '2026-12-06')).toEqual([]);
    recorded = updateTransaction(recorded, 't1', { ...occurrenceInput(o), amount: 260_000 });
    expect(dueOccurrences(recorded, '2026-12-06')).toEqual([]);
    expect(dueOccurrences(skipOccurrence(setup(), 'r1', '2026-12-05'), '2026-12-06')).toEqual([]);
  });

  it('ignores paused rules', () => {
    expect(dueOccurrences(setRulePaused(setup(), 'r1', true), '2026-12-06')).toEqual([]);
  });
});

describe('rules', () => {
  it('validates like a transaction', () => {
    expect(() => addRule(createDefaultData(), { ...internet, amount: 0 })).toThrow(ValidationError);
    expect(() => addRule(createDefaultData(), { ...internet, categoryId: 'salary' })).toThrow(ValidationError);
  });

  it('labels by category by default', () => {
    expect(rule(setup()).label).toBe('Internet');
  });

  it('makes a transaction repeat and links it as the first date', () => {
    let data = addTransaction(createDefaultData(), { ...occurrenceInput({ rule: { ...rule(setup()) }, date: '2026-11-20' }) }, 't1');
    data = ruleFromTransaction(data, data.transactions[0], 'monthly', 'r2');
    expect(data.recurring[0]).toMatchObject({ id: 'r2', schedule: { kind: 'monthly', day: 20, everyMonths: 1 }, startDate: '2026-11-20' });
    expect(data.transactions[0]).toMatchObject({ recurringId: 'r2', recurringDate: '2026-11-20' });
  });

  it('makes a transaction repeat every year on its date', () => {
    let data = addTransaction(createDefaultData(), { ...occurrenceInput({ rule: { ...rule(setup()) }, date: '2026-12-02' }) }, 't1');
    data = ruleFromTransaction(data, data.transactions[0], 'yearly', 'r2');
    expect(data.recurring[0].schedule).toEqual({ kind: 'monthly', day: 2, everyMonths: 12 });
    expect(nextOccurrence(data.recurring[0], '2026-12-03')).toBe('2027-12-02');
  });

  it('removing a rule keeps its transactions as normal ones', () => {
    const o = dueOccurrences(setup(), '2026-12-06')[0];
    const data = removeRule(recordOccurrence(setup(), 'r1', o.date, occurrenceInput(o), 't1'), 'r1');
    expect(data.recurring).toEqual([]);
    expect(data.transactions[0]).not.toHaveProperty('recurringId');
  });
});

describe('balance mode holds money for recurring payments before payday', () => {
  function onHand(): AppData {
    const data = setBudgetMode(setup(), 'balance');
    return {
      ...data,
      sources: data.sources.map((s) => (s.id === 'bank' ? { ...s, openingBalance: 5_000_000 } : s)),
    };
  }

  it('reserves the due date before payday (10/12)', () => {
    const plan = balancePlan(onHand(), '2026-12-01')!;
    expect(plan.recurringReserved).toBe(250_000);
    expect(plan.available).toBe(4_750_000);
  });

  it('once recorded: no longer reserved, and not counted as weekly spending', () => {
    const o = dueOccurrences(onHand(), '2026-12-06')[0];
    const data = recordOccurrence(onHand(), 'r1', o.date, occurrenceInput(o));
    const plan = balancePlan(data, '2026-12-06')!;
    expect(plan.recurringReserved).toBe(0);
    expect(plan.weekSpent).toBe(0);
    expect(plan.available).toBe(4_750_000);
  });

  it('does not hold twice when the category already has a plan', () => {
    const data = setFixedEstimate(onHand(), 'bills', 1_000_000);
    expect(balancePlan(data, '2026-12-01')!.recurringReserved).toBe(0);
  });
});
