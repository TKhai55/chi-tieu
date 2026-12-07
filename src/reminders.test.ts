import { describe, expect, it } from 'vitest';
import { addPerson } from './debts';
import { addRule } from './recurring';
import { setBudgetMode, setCategoryLimit } from './budget';
import { budgetReminders, scheduledReminders } from './reminders';
import { addSource } from './sources';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';
import type { AppData } from './types';

/** Card A (statement 10, due 25) paid from B, payday on the 10th, tracking from 28/11. */
function setup(): AppData {
  const base = createDefaultData();
  let data: AppData = { ...base, settings: { ...base.settings, periodStartDay: 10, paydayShift: 'none', trackingStart: '2026-11-28' } };
  data = addSource(data, { name: 'Shinhan', kind: 'bank', openingBalance: 2_000_000 }, 'b');
  data = addSource(
    data,
    { name: 'Tín dụng', kind: 'credit_card', openingBalance: -2_000_000, paymentSourceId: 'b', statementDay: 10, dueDay: 25 },
    'a',
  );
  return data;
}

const tags = (data: AppData, today: string) =>
  scheduledReminders(data, today)
    .filter((r) => !r.tag.startsWith('budget'))
    .map((r) => `${r.date} ${r.tag}`);

describe('scheduledReminders', () => {
  it('schedules payday, the card due date (3 days before and on the day)', () => {
    expect(tags(setup(), '2026-12-03')).toEqual([
      '2026-12-10 salary:2026-12',
      '2026-12-22 card:a:2026-12-22',
      '2026-12-25 card:a:2026-12-25',
    ]);
    const [card] = scheduledReminders(setup(), '2026-12-03').filter((r) => r.tag.startsWith('card'));
    expect(card.body).toContain('2.000.000');
  });

  it('asks to top up tomorrow while the paying account is short', () => {
    const data = addTransaction(setup(), { type: 'expense', amount: 300_000, date: '2026-12-03', categoryId: 'food', sourceId: 'a', note: '' });
    const topUp = scheduledReminders(data, '2026-12-03').find((r) => r.tag === 'topup:b')!;
    expect(topUp).toMatchObject({ date: '2026-12-04', title: 'Nạp tiền vào Shinhan' });
    expect(topUp.body).toContain('300.000');
  });

  it('adds recurring items and payback dates, and skips a payday already paid', () => {
    let data = addRule(setup(), {
      type: 'expense',
      amount: 104_000,
      estimated: false,
      categoryId: 'bills',
      sourceId: 'b',
      note: '',
      schedule: { kind: 'monthly', day: 2, everyMonths: 12 },
      startDate: '2026-12-02',
      label: 'Hội viên Grab',
    }, 'r');
    data = addPerson(data, { name: 'Nam', owed: 500_000, dueDate: '2026-12-15' }, 'nam');
    data = addTransaction(data, { type: 'income', amount: 20_000_000, date: '2026-12-09', categoryId: 'salary', sourceId: 'b', note: '' });
    const list = tags(data, '2026-12-03');
    expect(list).not.toContain('2026-12-10 salary:2026-12');
    expect(list).toContain('2026-12-15 debt:nam');
    expect(list.some((t) => t.startsWith('2027-12-02'))).toBe(false); // beyond 35 days
    expect(tags(data, '2027-11-20')).toContain('2027-12-02 recurring:r:2027-12-02');
  });

  it('nudges every month about a debt with no agreed date', () => {
    let data = addPerson(setup(), { name: 'Huy', owed: 400_000 }, 'huy');
    data = addTransaction(data, { type: 'transfer', amount: 100_000, date: '2026-11-20', categoryId: '', sourceId: 'huy', toSourceId: 'b', note: '' });
    expect(tags(data, '2026-12-03').filter((t) => t.includes('debt-stale'))).toEqual(['2026-12-20 debt-stale:huy']);
  });
});

describe('budgetReminders', () => {
  /** 7tr to spend, payday on the 10th (period 10/11 – 09/12/2026), money-on-hand budget. */
  function wallet(): AppData {
    const base = createDefaultData();
    const data: AppData = { ...base, settings: { ...base.settings, periodStartDay: 10, paydayShift: 'none', trackingStart: '2026-11-10' } };
    return setBudgetMode(addSource(data, { name: 'VCB', kind: 'bank', openingBalance: 7_000_000 }, 'v'), 'balance');
  }
  const spend = (data: AppData, date: string, amount: number, categoryId = 'food') =>
    addTransaction(data, { type: 'expense', amount, date, categoryId, sourceId: 'v', note: '' });

  it("tells next Monday's money, as it stands if nothing more is spent", () => {
    const monday = budgetReminders(wallet(), '2026-12-01').find((r) => r.tag === 'budget-week:2026-12-07')!;
    expect(monday.date).toBe('2026-12-07');
    expect(monday.title).toMatch(/^Tuần này tiêu được /);
    expect(monday.body).toContain('07/12 đến 09/12');
    // Next Monday falls in the next pay period: nothing yet.
    expect(budgetReminders(wallet(), '2026-12-08').some((r) => r.tag.startsWith('budget-week:'))).toBe(false);
  });

  it('notes once, the morning after, that the week went over', () => {
    const data = spend(spend(wallet(), '2026-12-01', 100_000), '2026-12-02', 6_000_000);
    const over = scheduledReminders(data, '2026-12-02').find((r) => r.tag === 'budget-week-over:2026-11-30')!;
    expect(over).toMatchObject({ date: '2026-12-03', title: 'Tuần này đã tiêu quá' });
    // The next days it is not sent again.
    expect(scheduledReminders(data, '2026-12-04').some((r) => r.tag.startsWith('budget-week-over'))).toBe(false);
  });

  it('warns the day after a category limit runs low, then when it is passed', () => {
    let data = setCategoryLimit(wallet(), 'food', 1_000_000);
    data = spend(spend(data, '2026-12-01', 500_000), '2026-12-02', 400_000);
    const low = budgetReminders(data, '2026-12-02').find((r) => r.tag.startsWith('budget-cat:food'))!;
    expect(low.date).toBe('2026-12-03');
    expect(low.title).toContain('90%');
    expect(low.body).toContain('100.000');
    data = spend(data, '2026-12-03', 200_000);
    const over = budgetReminders(data, '2026-12-03').find((r) => r.tag.startsWith('budget-cat:food'))!;
    expect(over.date).toBe('2026-12-04');
    expect(over.title).toMatch(/^Vượt budget /);
    expect(over.body).toContain('1.100.000');
  });
});
