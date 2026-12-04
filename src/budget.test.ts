import { describe, expect, it } from 'vitest';
import {
  dailyExclusion,
  dayLimits,
  allowance,
  balancePlan,
  dayWeighting,
  budgetSummary,
  categoryLimits,
  fixedItems,
  limitStatus,
  mondayOf,
  newlyCrossed,
  setBudgetMode,
  setBudgetTotal,
  setDayWeighting,
  setCategoryLimit,
  setFixedDone,
  setFixedEstimate,
  setPeriodEstimate,
  setPeriodTotal,
  setWeeklyFlexible,
} from './budget';
import { budgetGroupOf, setBudgetGroup } from './budgetGroups';
import { ValidationError } from './errors';
import { addDays, periodByKey } from './periods';
import { createDefaultData } from './storage';
import { addTransaction, type TransactionInput } from './transactions';
import type { AppData } from './types';

const period = periodByKey(createDefaultData().settings, '2026-11'); // 10/11 – 09/12/2026

function spend(data: AppData, date: string, categoryId: string, amount: number): AppData {
  return addTransaction(data, {
    type: 'expense',
    amount,
    date,
    categoryId,
    sourceId: 'cash',
    note: '',
  } as TransactionInput);
}

/** 10tr budget, rent 4tr and bills 1tr estimated, some spending. */
function setup(): AppData {
  let data = setBudgetTotal(createDefaultData(), 10_000_000);
  data = setFixedEstimate(data, 'housing.rent', 4_000_000);
  data = setFixedEstimate(data, 'bills', 1_000_000);
  data = spend(data, '2026-11-10', 'housing.rent', 4_000_000);
  data = spend(data, '2026-11-15', 'bills.electricity', 600_000);
  data = spend(data, '2026-11-12', 'food', 300_000);
  data = spend(data, '2026-11-13', 'travel.hotel', 2_000_000);
  return data;
}

describe('budget groups', () => {
  it('lets the user override a parent and a subcategory', () => {
    let data = createDefaultData();
    expect(budgetGroupOf(data, 'housing.household')).toBe('flexible');
    data = setBudgetGroup(data, 'housing', 'fixed');
    expect(budgetGroupOf(data, 'housing.household')).toBe('fixed');
    data = setBudgetGroup(data, 'housing.household', 'flexible');
    expect(budgetGroupOf(data, 'housing.household')).toBe('flexible');
    data = setBudgetGroup(data, 'housing.household', null);
    expect(budgetGroupOf(data, 'housing.household')).toBe('fixed');
  });
});

describe('fixedItems', () => {
  it('matches spending to the sub or parent estimate and lists unplanned fixed costs', () => {
    const data = spend(setup(), '2026-11-20', 'insurance.health', 500_000);
    expect(fixedItems(data, period)).toEqual([
      { id: 'housing.rent', estimate: 4_000_000, actual: 4_000_000, done: false },
      { id: 'bills', estimate: 1_000_000, actual: 600_000, done: false },
      { id: 'insurance.health', estimate: 0, actual: 500_000, done: false },
    ]);
  });

  it('treats every item as done once the period is over', () => {
    expect(fixedItems(setup(), period, '2026-12-10').every((i) => i.done)).toBe(true);
    expect(fixedItems(setup(), period, '2026-12-09').some((i) => i.done)).toBe(false);
  });
});

describe('budgetSummary', () => {
  it('reserves estimates for fixed costs and keeps off-budget apart', () => {
    expect(budgetSummary(setup(), period)).toEqual({
      total: 10_000_000,
      fixedReserved: 5_000_000,
      fixedSpent: 4_600_000,
      flexiblePool: 5_000_000,
      flexibleSpent: 300_000,
      flexibleRemaining: 4_700_000,
      spent: 4_900_000,
      offBudgetSpent: 2_000_000,
      fixedSavings: 0,
    });
  });

  it('moves what a done fixed item saved into the flexible pool', () => {
    const data = setFixedDone(setup(), '2026-11', 'bills', true);
    const summary = budgetSummary(data, period);
    expect(summary.fixedSavings).toBe(400_000);
    expect(summary.flexiblePool).toBe(5_400_000);
  });

  it('takes an overrun out of the flexible pool even before it is done', () => {
    const data = spend(setup(), '2026-11-16', 'bills.water', 700_000); // bills now 1.3tr > 1tr
    expect(budgetSummary(data, period).flexiblePool).toBe(4_700_000);
  });
});

describe('mondayOf', () => {
  it('finds the Monday of the week', () => {
    expect(mondayOf('2026-11-18')).toBe('2026-11-16'); // Wednesday
    expect(mondayOf('2026-11-16')).toBe('2026-11-16'); // Monday
    expect(mondayOf('2026-11-22')).toBe('2026-11-16'); // Sunday
  });
});

describe('allowance', () => {
  it('spreads the flexible pool left at week start over the remaining days', () => {
    const data = spend(setup(), '2026-11-17', 'food', 200_000);
    expect(allowance(data, period, '2026-11-18')).toEqual({
      weekStart: '2026-11-16',
      weekEnd: '2026-11-22',
      // (5tr − 300k spent before Monday) × 7 / 24 days left from Monday
      weekAllowance: 1_370_833,
      weekSpent: 200_000,
      weekRemaining: 1_170_833,
      // (5tr − 500k) / 22 days left from today
      todayAllowance: 204_545,
      todaySpent: 0,
      todayRemaining: 204_545,
      daysLeft: 22,
    });
  });

  it('ignores fixed and off-budget spending', () => {
    const base = allowance(setup(), period, '2026-11-18')!;
    const withTrip = spend(setup(), '2026-11-17', 'travel', 3_000_000);
    expect(allowance(withTrip, period, '2026-11-18')!.weekRemaining).toBe(base.weekRemaining);
  });

  it('shrinks next week after overspending this week', () => {
    const calm = allowance(setup(), period, '2026-11-23')!.weekAllowance;
    const splurge = spend(setup(), '2026-11-17', 'shopping', 2_000_000);
    expect(allowance(splurge, period, '2026-11-23')!.weekAllowance).toBeLessThan(calm);
  });

  it('cuts weeks at the period edges', () => {
    const first = allowance(setup(), period, '2026-11-11')!;
    expect([first.weekStart, first.weekEnd]).toEqual(['2026-11-10', '2026-11-15']);
    const last = allowance(setup(), period, '2026-12-08')!;
    expect([last.weekStart, last.weekEnd]).toEqual(['2026-12-07', '2026-12-09']);
  });

  it('is null without a budget or outside the period', () => {
    expect(allowance(createDefaultData(), period, '2026-11-18')).toBeNull();
    expect(allowance(setup(), period, '2026-12-10')).toBeNull();
  });
});

describe('category limits', () => {
  it('reports 80% warning and over', () => {
    expect(limitStatus(79, 100)).toBe('ok');
    expect(limitStatus(80, 100)).toBe('warning');
    expect(limitStatus(101, 100)).toBe('over');
  });

  it('counts subcategories toward the parent limit', () => {
    let data = setCategoryLimit(setup(), 'food', 400_000);
    data = spend(data, '2026-11-20', 'food.coffee', 50_000);
    expect(categoryLimits(data, period)).toEqual([
      { categoryId: 'food', limit: 400_000, spent: 350_000, status: 'warning' },
    ]);
  });

  it('reports only limits that just got worse', () => {
    const before = setCategoryLimit(setup(), 'food', 400_000);
    const after = spend(before, '2026-11-20', 'food', 150_000); // 450k > 400k
    expect(newlyCrossed(before, after, period)).toEqual([
      { categoryId: 'food', status: 'over', spent: 450_000, limit: 400_000 },
    ]);
    expect(newlyCrossed(after, spend(after, '2026-11-21', 'food', 1), period)).toEqual([]);
  });

  it('reports the total budget crossing 80%', () => {
    const before = setup(); // 4.9tr of 10tr
    const after = spend(before, '2026-11-20', 'shopping', 3_200_000); // 8.1tr
    expect(newlyCrossed(before, after, period)).toEqual([
      { categoryId: null, status: 'warning', spent: 8_100_000, limit: 10_000_000 },
    ]);
  });
});

describe('editing', () => {
  it('removes an estimate or limit set to 0 and rejects bad amounts', () => {
    const data = setFixedEstimate(setCategoryLimit(setup(), 'food', 0), 'bills', 0);
    expect(data.budget.fixedEstimates).toEqual({ 'housing.rent': 4_000_000 });
    expect(data.budget.categoryLimits).toEqual({});
    expect(() => setBudgetTotal(data, -1)).toThrow(ValidationError);
  });

  it('ticks and unticks done items per period', () => {
    let data = setFixedDone(setup(), '2026-11', 'bills', true);
    expect(data.budget.fixedDone).toEqual({ '2026-11': ['bills'] });
    data = setFixedDone(data, '2026-11', 'bills', false);
    expect(data.budget.fixedDone).toEqual({});
  });
});

describe('starting mid-period (tracking start and one-off period total)', () => {
  /** Started using the app on Saturday 28/11 with 3tr for the rest of the period. */
  function midPeriod(): AppData {
    let data = setBudgetTotal(createDefaultData(), 12_000_000);
    data = setFixedEstimate(data, 'housing.rent', 4_000_000);
    data = setFixedEstimate(data, 'bills', 1_000_000);
    data = setPeriodTotal(data, '2026-11', 3_000_000);
    data = setFixedDone(data, '2026-11', 'housing.rent', true); // paid before using the app
    return { ...data, settings: { ...data.settings, trackingStart: '2026-11-28' } };
  }

  it('uses the period total and frees the reserve of a fixed cost paid earlier', () => {
    const summary = budgetSummary(midPeriod(), period);
    expect(summary.total).toBe(3_000_000);
    expect(summary.flexiblePool).toBe(2_000_000);
  });

  it('starts the first week on the tracking day, not the Monday before', () => {
    const a = allowance(midPeriod(), period, '2026-11-28')!;
    expect([a.weekStart, a.weekEnd]).toEqual(['2026-11-28', '2026-11-29']);
    // 2tr over the 12 days left × the 2 days of this week
    expect(a.weekAllowance).toBe(333_333);
    expect(a.todayAllowance).toBe(166_667);
  });

  it('goes back to the usual total in the next period', () => {
    const next = periodByKey(createDefaultData().settings, '2026-12');
    expect(budgetSummary(midPeriod(), next).total).toBe(12_000_000);
  });

  it('removes a one-off total', () => {
    expect(setPeriodTotal(midPeriod(), '2026-11', null).budget.totalOverrides).toEqual({});
  });
});

describe('weekly budget mode', () => {
  /** 1tr7 a week for day-to-day spending, bills estimated at 1tr. */
  function weekly(): AppData {
    let data = setBudgetMode(createDefaultData(), 'weekly');
    data = setWeeklyFlexible(data, 1_700_000);
    data = setFixedEstimate(data, 'bills', 1_000_000);
    return data;
  }

  it('turns the weekly amount into the period’s flexible money', () => {
    // 10/11 – 09/12 is 30 days: 1.7tr × 30 / 7
    const summary = budgetSummary(weekly(), period);
    expect(summary.flexiblePool).toBe(7_285_714);
    expect(summary.total).toBe(8_285_714);
  });

  it('gives exactly the weekly amount when spending kept the weekly pace', () => {
    // 10–15/11 is 6 days at 1.7tr / 7 a day
    const data = spend(weekly(), '2026-11-12', 'food', 1_457_143);
    expect(allowance(data, period, '2026-11-18')!.weekAllowance).toBe(1_700_000);
  });

  it('rolls unspent days into the remaining weeks', () => {
    // Nothing spent 10–15/11: 7.29tr over the 24 days from Monday 16/11
    expect(allowance(weekly(), period, '2026-11-18')!.weekAllowance).toBe(2_125_000);
  });

  it('prorates a first period that started mid-way, without a one-off total', () => {
    const data = { ...weekly(), settings: { ...weekly().settings, trackingStart: '2026-11-28' } };
    expect(budgetSummary(data, period).flexiblePool).toBe(2_914_286); // 12 days
    const first = allowance(data, period, '2026-11-28')!;
    expect(first.weekAllowance).toBe(485_714); // Sat + Sun
    // Nothing spent that weekend: it rolls into the following week.
    expect(allowance(data, period, '2026-11-30')!.weekAllowance).toBe(2_040_000);
  });

  it('adds what a fixed cost saved and ignores one paid before tracking', () => {
    let data = setFixedEstimate(weekly(), 'housing.rent', 4_000_000);
    data = setFixedDone(data, '2026-11', 'housing.rent', true); // paid before, nothing recorded
    data = spend(data, '2026-11-15', 'bills.electricity', 600_000);
    data = setFixedDone(data, '2026-11', 'bills', true); // 400k left over
    expect(budgetSummary(data, period).flexiblePool).toBe(7_285_714 + 400_000);
  });

  it('takes a fixed overrun out of weekly money', () => {
    const data = spend(weekly(), '2026-11-15', 'bills', 1_300_000);
    expect(budgetSummary(data, period).flexiblePool).toBe(7_285_714 - 300_000);
  });

  it('counts as no budget until a weekly amount is set', () => {
    expect(allowance(setBudgetMode(createDefaultData(), 'weekly'), period, '2026-11-18')).toBeNull();
  });
});

describe('balance mode (money on hand until payday)', () => {
  /**
   * The user's real case on Sat 28/11: 7.741tr spendable, rent ≈ 2.6tr every month,
   * a trip ≈ 1.8tr to pay this period only, payday Thu 10/12.
   */
  function onHand(weighting: 'equal' | 'custom' = 'equal'): AppData {
    let data = setBudgetMode(createDefaultData(), 'balance');
    data = {
      ...data,
      sources: data.sources.map((s) => (s.id === 'bank' ? { ...s, openingBalance: 7_741_000 } : s)),
      settings: { ...data.settings, trackingStart: '2026-11-28' },
    };
    data = setFixedEstimate(data, 'housing.rent', 2_600_000);
    data = setPeriodEstimate(data, '2026-11', 'travel', 1_800_000);
    return setDayWeighting(data, weighting, 0.65);
  }

  it('takes planned payments off the money on hand', () => {
    const plan = balancePlan(onHand(), '2026-11-28')!;
    expect([plan.spendable, plan.reserved, plan.available]).toEqual([7_741_000, 4_400_000, 3_341_000]);
    expect(plan.lastDay).toBe('2026-12-09');
  });

  it('splits by days when weighting is equal, partial weeks included', () => {
    const plan = balancePlan(onHand(), '2026-11-28')!;
    expect([plan.weekStart, plan.weekEnd, plan.weekAllowance]).toEqual(['2026-11-28', '2026-11-29', 556_833]);
    expect(plan.nextWeeks).toEqual([
      { start: '2026-11-30', end: '2026-12-06', amount: 1_948_917 },
      { start: '2026-12-07', end: '2026-12-09', amount: 835_250 },
    ]);
  });

  it('gives a weekend-only week most of a week when weekends weigh 65%', () => {
    const plan = balancePlan(onHand('custom'), '2026-11-28')!;
    expect(plan.weekAllowance).toBe(1_167_554);
    expect(plan.nextWeeks.map((w) => w.amount)).toEqual([1_796_236, 377_210]);
  });

  it('rolls money left unspent into the next week', () => {
    const projected = balancePlan(onHand(), '2026-11-28')!.nextWeeks[0].amount;
    const monday = balancePlan(onHand(), '2026-11-30')!;
    expect(monday.weekAllowance).toBe(2_338_700);
    expect(monday.weekAllowance).toBeGreaterThan(projected);
  });

  it('shrinks later weeks after overspending', () => {
    const data = spend(onHand(), '2026-11-28', 'food', 1_000_000); // paid from cash = spending account
    const plan = balancePlan(data, '2026-11-28')!;
    expect(plan.weekRemaining).toBe(556_833 - 1_000_000);
    expect(plan.nextWeeks[0].amount).toBe(1_638_700);
  });

  it('keeps planned payments out of weekly spending and settles the difference when done', () => {
    let data = spend(onHand(), '2026-11-29', 'housing.rent', 2_500_000);
    expect(balancePlan(data, '2026-11-29')!.weekSpent).toBe(0);
    expect(balancePlan(data, '2026-11-29')!.available).toBe(3_341_000); // 100k still held
    data = setFixedDone(data, '2026-11', 'housing.rent', true);
    expect(balancePlan(data, '2026-11-29')!.available).toBe(3_441_000);
  });

  it('pays any category from its own plan, even a usually flexible one', () => {
    let data = setPeriodEstimate(onHand(), '2026-11', 'shopping', 1_500_000);
    data = spend(data, '2026-11-28', 'shopping.shoes', 400_000);
    expect(balancePlan(data, '2026-11-28')!.weekSpent).toBe(0);
  });

  it('stops once the expected payday has come', () => {
    // 10/1/2027 is a Sunday, so salary is expected Friday 8/1: nothing left to spread on 8–9/1.
    expect(balancePlan(onHand(), '2027-01-07')).not.toBeNull();
    expect(balancePlan(onHand(), '2027-01-08')).toBeNull();
  });
});

describe('dayWeighting (auto)', () => {
  it('uses equal days until it has a few weeks of history', () => {
    const data = { ...createDefaultData(), settings: { ...createDefaultData().settings, trackingStart: '2026-11-28' } };
    expect(dayWeighting(data, '2026-12-05')).toMatchObject({ source: 'learning', weeks: 0 });
  });

  it('learns a weekend-heavy pattern, blended toward equal', () => {
    let data: AppData = {
      ...createDefaultData(),
      settings: { ...createDefaultData().settings, trackingStart: '2026-11-02' },
    };
    for (const monday of ['2026-11-02', '2026-11-09', '2026-11-16']) {
      data = spend(data, monday, 'food', 100_000); // Monday
      data = spend(data, addDays(monday, 5), 'entertainment', 800_000); // Saturday
      data = spend(data, addDays(monday, 6), 'food', 600_000); // Sunday
    }
    const w = dayWeighting(data, '2026-11-25');
    expect(w.source).toBe('learned');
    expect(w.weeks).toBe(3);
    // raw weekend share 1.4 / 1.5 = 93%; blended 0.7 × 93% + 0.3 × 2/7 ≈ 74%
    expect(w.weekendShare).toBeCloseTo(0.739, 2);
  });
});

describe('dayLimits', () => {
  /** Balance mode, equal days, 3.5tr to last from Mon 30/11 until payday Thu 10/12. */
  function onHand(): AppData {
    const base = createDefaultData();
    return {
      ...base,
      settings: { ...base.settings, periodStartDay: 10, paydayShift: 'none', trackingStart: '2026-11-30' },
      budget: { ...base.budget, mode: 'balance', dayWeighting: 'equal' },
      sources: base.sources.map((s) => (s.id === 'bank' ? { ...s, openingBalance: 3_500_000 } : s)),
    };
  }
  const pay = (data: AppData, date: string, amount: number, categoryId = 'food') =>
    addTransaction(data, { type: 'expense', amount, date, categoryId, sourceId: 'bank', note: '' });

  it("splits the week's money as planned on Monday and flags days over it", () => {
    let data = pay(onHand(), '2026-12-01', 200_000);
    data = pay(data, '2026-12-02', 400_000);
    data = pay(data, '2026-12-03', 2_500_000, 'housing.rent'); // fixed: not day-to-day
    const limits = dayLimits(data, ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-08', '2026-12-10']);
    // 3.5tr over 10 days → 350k a day in the first week.
    expect(limits.get('2026-12-01')).toEqual({ limit: 350_000, spent: 200_000, over: false });
    expect(limits.get('2026-12-02')).toMatchObject({ limit: 350_000, over: true });
    expect(limits.get('2026-12-03')).toMatchObject({ spent: 0, over: false });
    // Next week starts from what was left on its Monday: 400k over 3 days.
    expect(limits.get('2026-12-08')?.limit).toBe(133_333);
    // Payday has come: no plan for the new period yet.
    expect(limits.has('2026-12-10')).toBe(false);
  });

  it('says why an expense is not day-to-day spending', () => {
    let data = { ...onHand(), sources: [...onHand().sources, { id: 'acb', name: 'ACB', kind: 'bank' as const, openingBalance: 1_000_000, spendable: false }] };
    data = pay(data, '2026-12-01', 2_500_000, 'housing.rent');
    data = pay(data, '2026-12-01', 900_000, 'travel');
    data = addTransaction(data, { type: 'expense', amount: 50_000, date: '2026-12-01', categoryId: 'food', sourceId: 'acb', note: '' });
    data = pay(data, '2026-12-01', 40_000);
    data = { ...data, transactions: [...data.transactions, { ...data.transactions[3], id: 'r1', recurringId: 'rule' }] };
    expect(data.transactions.map((t) => dailyExclusion(data, t))).toEqual(['fixed', 'off_budget', 'reserve', null, 'recurring']);
    expect(dayLimits(data, ['2026-12-01']).get('2026-12-01')?.spent).toBe(40_000);
  });

  it('counts what someone paid for you, but not a debt you let go', () => {
    let data = { ...onHand(), sources: [...onHand().sources, { id: 'nam', name: 'Nam', kind: 'person' as const, openingBalance: 0 }] };
    data = addTransaction(data, { type: 'expense', amount: 120_000, date: '2026-12-01', categoryId: 'food', sourceId: 'nam', note: '' });
    data = { ...data, transactions: [...data.transactions, { ...data.transactions[0], id: 'w', categoryId: 'gifts', writeOff: true }] };
    expect(data.transactions.map((t) => dailyExclusion(data, t))).toEqual([null, 'write_off']);
  });
});
