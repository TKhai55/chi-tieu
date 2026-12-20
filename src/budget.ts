import { MAX_AMOUNT } from './amount';
import { totals } from './balances';
import { budgetGroupOf } from './budgetGroups';
import { parentCategoryId } from './categories';
import { parseISODate } from './dates';
import { ValidationError } from './errors';
import { filterTransactions } from './filters';
import { expectedPayday, type Payday } from './payday';
import { openOccurrences, type Occurrence } from './recurring';
import { addDays, daysBetween, periodOf, shiftKey, type Period } from './periods';
import { cardReserve, isSpendable } from './sources';
import type { AppData, BudgetSettings, Transaction } from './types';

// ---------- Totals ----------

/** The period's own total if one was set, else the usual total. (period mode) */
export function effectiveTotal(data: AppData, periodKey: string): number {
  return data.budget.totalOverrides[periodKey] ?? data.budget.total;
}

/** Whether a budget is set up for this period in the current mode. */
export function hasBudget(data: AppData, period: Period): boolean {
  switch (data.budget.mode) {
    case 'balance':
      return true;
    case 'weekly':
      return data.budget.weeklyFlexible > 0;
    default:
      return effectiveTotal(data, period.key) > 0;
  }
}

/** Days of the period that have records (from tracking start), inclusive. */
export function trackedDays(data: AppData, period: Period): number {
  return Math.max(daysBetween(trackedStart(data, period), period.end) + 1, 0);
}

/** Start of the part of a period that has records: the later of its start and trackingStart. */
export function trackedStart(data: AppData, period: Period): string {
  const tracking = data.settings.trackingStart;
  return tracking && tracking > period.start ? tracking : period.start;
}

// ---------- Fixed costs ----------

export interface FixedItem {
  /** Category or subcategory id the estimate is set on (or that had unplanned fixed spending). */
  id: string;
  estimate: number;
  actual: number;
  done: boolean;
}

/** What a fixed item takes out of the budget: the real amount once done, else at least the estimate. */
export function fixedAllowance(item: FixedItem): number {
  return item.done ? item.actual : Math.max(item.estimate, item.actual);
}

/** Planned amounts for a period: the recurring ones plus that period's own (which win). */
/** Merged estimates per period, kept per budget object (asked for every transaction shown). */
const estimateCache = new WeakMap<BudgetSettings, Map<string, Record<string, number>>>();

export function estimatesFor(data: AppData, periodKey: string): Record<string, number> {
  let cache = estimateCache.get(data.budget);
  if (!cache) {
    cache = new Map();
    estimateCache.set(data.budget, cache);
  }
  let estimates = cache.get(periodKey);
  if (!estimates) {
    estimates = { ...data.budget.fixedEstimates, ...(data.budget.periodEstimates[periodKey] ?? {}) };
    cache.set(periodKey, estimates);
  }
  return estimates;
}

/**
 * The planned item a transaction is paid from: its own category's estimate, else its parent's.
 * Spending in a planned category comes out of that plan, never out of weekly money.
 */
function plannedKey(data: AppData, t: Transaction, estimates: Record<string, number>): string | null {
  if (t.categoryId in estimates) return t.categoryId;
  const parentId = parentCategoryId(data, t.categoryId);
  return parentId in estimates ? parentId : null;
}

/** Spending that comes out of day-to-day money: not planned, and in the flexible group. */
function isFlexibleSpend(data: AppData, t: Transaction, estimates: Record<string, number>): boolean {
  return plannedKey(data, t, estimates) === null && budgetGroupOf(data, t.categoryId) === 'flexible';
}

function expensesIn(data: AppData, start: string, end: string): Transaction[] {
  if (end < start) return [];
  return filterTransactions(data, { range: { start, end }, type: 'expense' });
}

/** Items are done when ticked, or all of them once `today` is past the period. */
export function fixedItems(data: AppData, period: Period, today?: string): FixedItem[] {
  const periodOver = today !== undefined && today > period.end;
  const done = new Set(data.budget.fixedDone[period.key] ?? []);
  const estimates = estimatesFor(data, period.key);
  const actual = new Map<string, number>();
  for (const t of expensesIn(data, period.start, period.end)) {
    const planned = plannedKey(data, t, estimates);
    if (planned === null && budgetGroupOf(data, t.categoryId) !== 'fixed') continue;
    const key = planned ?? t.categoryId;
    actual.set(key, (actual.get(key) ?? 0) + t.amount);
  }
  const ids = new Set([...Object.keys(estimates), ...actual.keys()]);
  return [...ids].map((id) => ({
    id,
    estimate: estimates[id] ?? 0,
    actual: actual.get(id) ?? 0,
    done: periodOver || done.has(id),
  }));
}

// ---------- Period summary ----------

export interface BudgetSummary {
  total: number;
  /** Sum of fixed allowances (estimates, or actuals once done). */
  fixedReserved: number;
  fixedSpent: number;
  /** Money left for day-to-day spending after reserving fixed costs. */
  flexiblePool: number;
  flexibleSpent: number;
  flexibleRemaining: number;
  /** Fixed + flexible actually spent (off-budget not included). */
  spent: number;
  offBudgetSpent: number;
  /** Estimate − actual over done items: positive means it went back to flexible. */
  fixedSavings: number;
}

/** Unplanned spending in one budget group (planned categories are counted in their item). */
function sumWhere(data: AppData, transactions: Transaction[], group: string, periodKey: string): number {
  const estimates = estimatesFor(data, periodKey);
  return transactions
    .filter((t) => plannedKey(data, t, estimates) === null && budgetGroupOf(data, t.categoryId) === group)
    .reduce((sum, t) => sum + t.amount, 0);
}

export function budgetSummary(data: AppData, period: Period, today?: string): BudgetSummary {
  const items = fixedItems(data, period, today);
  const expenses = expensesIn(data, period.start, period.end);
  const fixedReserved = items.reduce((sum, i) => sum + fixedAllowance(i), 0);
  const fixedSpent = items.reduce((sum, i) => sum + i.actual, 0);
  const flexibleSpent = sumWhere(data, expenses, 'flexible', period.key);
  let total: number;
  let flexiblePool: number;
  if (data.budget.mode === 'weekly') {
    // Weekly money for the tracked days, plus what fixed costs saved or minus what they overran.
    // An item ticked done with nothing recorded was paid before tracking: it neither adds nor takes.
    const fixedAdjust = items.reduce(
      (sum, i) =>
        sum + (i.done && i.actual > 0 ? i.estimate - i.actual : Math.min(0, i.estimate - i.actual)),
      0,
    );
    flexiblePool = Math.round((data.budget.weeklyFlexible * trackedDays(data, period)) / 7) + fixedAdjust;
    total = flexiblePool + fixedReserved;
  } else {
    total = effectiveTotal(data, period.key);
    flexiblePool = total - fixedReserved;
  }
  return {
    total,
    fixedReserved,
    fixedSpent,
    flexiblePool,
    flexibleSpent,
    flexibleRemaining: flexiblePool - flexibleSpent,
    spent: fixedSpent + flexibleSpent,
    offBudgetSpent: sumWhere(data, expenses, 'off_budget', period.key),
    fixedSavings: items.filter((i) => i.done).reduce((sum, i) => sum + i.estimate - i.actual, 0),
  };
}

// ---------- Weekly and daily allowance ----------

export interface Allowance {
  weekStart: string;
  weekEnd: string;
  /** This week's share of what was left at its start. */
  weekAllowance: number;
  weekSpent: number;
  weekRemaining: number;
  todayAllowance: number;
  todaySpent: number;
  todayRemaining: number;
  /** Days left in the period, today included. */
  daysLeft: number;
}

/** Monday of the week containing `date`. */
export function mondayOf(date: string): string {
  const day = parseISODate(date)!.getDay(); // 0 = Sunday
  return addDays(date, -((day + 6) % 7));
}

/**
 * Spreads what is left of the flexible pool evenly over the remaining days, so a week that
 * overspends shrinks the following weeks and an underspending week grows them.
 * Weeks run Monday–Sunday, cut at the period's edges. Null when no budget or not current.
 */
export function allowance(data: AppData, period: Period, today: string): Allowance | null {
  if (!hasBudget(data, period) || today < period.start || today > period.end) return null;
  const { flexiblePool } = budgetSummary(data, period, today);
  const flexibleBetween = (start: string, end: string) =>
    sumWhere(data, expensesIn(data, start, end), 'flexible', period.key);

  // A week never reaches back before the period or before tracking began.
  const floor = trackedStart(data, period);
  const weekStart = mondayOf(today) < floor ? floor : mondayOf(today);
  const sunday = addDays(mondayOf(today), 6);
  const weekEnd = sunday > period.end ? period.end : sunday;

  const leftAtWeekStart = flexiblePool - flexibleBetween(period.start, addDays(weekStart, -1));
  const daysFromWeekStart = daysBetween(weekStart, period.end) + 1;
  const weekDays = daysBetween(weekStart, weekEnd) + 1;
  const weekAllowance = Math.round((leftAtWeekStart * weekDays) / daysFromWeekStart);
  const weekSpent = flexibleBetween(weekStart, weekEnd);

  const leftAtToday = flexiblePool - flexibleBetween(period.start, addDays(today, -1));
  const daysLeft = daysBetween(today, period.end) + 1;
  const todayAllowance = Math.round(leftAtToday / daysLeft);
  const todaySpent = flexibleBetween(today, today);

  return {
    weekStart,
    weekEnd,
    weekAllowance,
    weekSpent,
    weekRemaining: weekAllowance - weekSpent,
    todayAllowance,
    todaySpent,
    todayRemaining: todayAllowance - todaySpent,
    daysLeft,
  };
}

// ---------- Balance mode: money on hand until payday ----------

/** Share of a week's day-to-day spending per weekday, indexed like Date.getDay() (0 = Sunday). */
export type DayWeights = number[];

export interface Weighting {
  weights: DayWeights;
  /** What the weights come from; "learning" = auto but not enough history yet (equal used). */
  source: 'learned' | 'learning' | 'equal' | 'custom';
  /** Saturday + Sunday share, 0–1. */
  weekendShare: number;
  /** Full weeks of history used (auto mode). */
  weeks: number;
}

const EQUAL: DayWeights = Array(7).fill(1 / 7);
/** Full weeks of history needed before learning, and how many to look back at most. */
const MIN_LEARN_WEEKS = 3;
const MAX_LEARN_WEEKS = 8;
/** Learned shares are blended with equal ones so a single odd week can't swing things. */
const LEARN_BLEND = 0.7;

function weekendOf(weights: DayWeights): number {
  return weights[0] + weights[6];
}

function customWeights(share: number): DayWeights {
  return [share / 2, ...Array(5).fill((1 - share) / 5), share / 2];
}

/**
 * How spending splits across weekdays: learned from the user's own recent weeks of
 * day-to-day spending, equal per day, or a fixed weekend share.
 */
export function dayWeighting(data: AppData, today: string): Weighting {
  const mode = data.budget.dayWeighting;
  if (mode === 'equal') return { weights: EQUAL, source: 'equal', weekendShare: 2 / 7, weeks: 0 };
  if (mode === 'custom') {
    const share = data.budget.weekendShare;
    return { weights: customWeights(share), source: 'custom', weekendShare: share, weeks: 0 };
  }

  const tracking = data.settings.trackingStart ?? '0000-00-00';
  const perDay = Array(7).fill(0);
  let weeks = 0;
  let monday = addDays(mondayOf(today), -7);
  while (weeks < MAX_LEARN_WEEKS && monday >= tracking) {
    const sunday = addDays(monday, 6);
    const periodKey = periodOf(data.settings, monday).key;
    const estimates = estimatesFor(data, periodKey);
    for (const t of expensesIn(data, monday, sunday)) {
      if (!isFlexibleSpend(data, t, estimates)) continue;
      perDay[parseISODate(t.date)!.getDay()] += t.amount;
    }
    weeks += 1;
    monday = addDays(monday, -7);
  }
  const total = perDay.reduce((a, b) => a + b, 0);
  if (weeks < MIN_LEARN_WEEKS || total <= 0) {
    return { weights: EQUAL, source: 'learning', weekendShare: 2 / 7, weeks };
  }
  const weights = perDay.map((v) => LEARN_BLEND * (v / total) + (1 - LEARN_BLEND) / 7);
  return { weights, source: 'learned', weekendShare: weekendOf(weights), weeks };
}

function weightBetween(weights: DayWeights, start: string, end: string): number {
  let sum = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) sum += weights[parseISODate(d)!.getDay()];
  return sum;
}

export interface WeekShare {
  start: string;
  end: string;
  amount: number;
}

export interface BalancePlan {
  period: Period;
  payday: Payday;
  /** Last day the money has to last: the day before the expected payday (within the period). */
  lastDay: string;
  /** Money in spending accounts (credit debts included). */
  spendable: number;
  /** Still to pay on planned items (estimate − paid so far, unless ticked done). */
  reserved: number;
  /** Part of `reserved` for recurring payments due before payday and not recorded yet. */
  recurringReserved: number;
  recurringDue: Occurrence[];
  /** spendable − reserved: what is left for day-to-day spending until payday. */
  available: number;
  weekStart: string;
  weekEnd: string;
  weekAllowance: number;
  weekSpent: number;
  weekRemaining: number;
  /** The following (possibly partial) weeks until payday, with their share. */
  nextWeeks: WeekShare[];
  weighting: Weighting;
}

/** Why an expense is not day-to-day spending. */
export type DailyExclusion = 'planned' | 'fixed' | 'recurring' | 'off_budget' | 'reserve' | 'write_off' | 'installment';

/**
 * Why an expense does not come out of the day-to-day (weekly) money, or null when it does.
 * The one rule behind the weekly money, the day limits and the list's day totals.
 */
export function dailyExclusion(data: AppData, t: Transaction): DailyExclusion | null {
  if (t.type !== 'expense') return null;
  if (t.writeOff) return 'write_off';
  // Card spending paid out of a reserve's savings, not out of spending money.
  if (t.fromReserve && cardReserve(data, t.sourceId)) return 'reserve';
  // Paid part by part on the card's statements, not out of one day's money.
  if (t.installment && t.installment.months > 1) return 'installment';
  if (data.budget.mode === 'balance') {
    // Balance mode counts money in spending accounts; recurring payments were held ahead.
    // Someone paying for you counts too: what you owe them comes off the money you have.
    const source = data.sources.find((s) => s.id === t.sourceId);
    if (!source || (!isSpendable(source) && source.kind !== 'person')) return 'reserve';
    if (t.recurringId) return 'recurring';
  }
  if (plannedKey(data, t, estimatesFor(data, periodOf(data.settings, t.date).key)) !== null) return 'planned';
  const group = budgetGroupOf(data, t.categoryId);
  return group === 'flexible' ? null : group;
}

/** Day-to-day spending between two dates. */
function dailySpend(data: AppData, start: string, end: string): number {
  return expensesIn(data, start, end)
    .filter((t) => dailyExclusion(data, t) === null)
    .reduce((sum, t) => sum + t.amount, 0);
}

/**
 * Balance mode: what is in spending accounts, minus what is still planned to be paid, spread
 * over the weeks until payday by how this person spreads spending across the week.
 * Recomputed from real balances, so unspent money grows later weeks and overspending
 * shrinks them. Null once payday has come (nothing left to spread).
 */
export function balancePlan(data: AppData, today: string): BalancePlan | null {
  const period = periodOf(data.settings, today);
  const payday = expectedPayday(data, shiftKey(period.key, 1));
  const beforePayday = addDays(payday.expected, -1);
  const lastDay = beforePayday < period.end ? beforePayday : period.end;
  if (lastDay < today) return null;

  const plannedReserved = fixedItems(data, period, today).reduce(
    (sum, i) => sum + (i.done ? 0 : Math.max(i.estimate - i.actual, 0)),
    0,
  );
  // Recurring payments still to come before payday, unless their category already has a plan.
  const estimates = estimatesFor(data, period.key);
  const from = trackedStart(data, period);
  const recurringDue = openOccurrences(data, from, lastDay).filter(
    (o) =>
      o.rule.type === 'expense' &&
      plannedKey(data, { categoryId: o.rule.categoryId } as Transaction, estimates) === null,
  );
  const recurringReserved = recurringDue.reduce((sum, o) => sum + o.rule.amount, 0);
  const reserved = plannedReserved + recurringReserved;
  const { spendable } = totals(data, today);
  const available = spendable - reserved;
  const weighting = dayWeighting(data, today);
  const w = weighting.weights;

  const tracking = data.settings.trackingStart;
  const monday = mondayOf(today);
  const weekStart = tracking && tracking > monday && tracking <= today ? tracking : monday;
  const sunday = addDays(monday, 6);
  const weekEnd = sunday < lastDay ? sunday : lastDay;

  const weekSpent = dailySpend(data, weekStart, weekEnd);
  const atWeekStart = available + weekSpent;
  const weekAllowance = Math.round(
    (atWeekStart * weightBetween(w, weekStart, weekEnd)) / weightBetween(w, weekStart, lastDay),
  );
  const weekRemaining = weekAllowance - weekSpent;

  // What is left after this week (less if this week went over) goes to the weeks after.
  const nextWeeks: WeekShare[] = [];
  const futurePool = available - Math.max(weekRemaining, 0);
  const nextStart = addDays(weekEnd, 1);
  const futureWeight = nextStart <= lastDay ? weightBetween(w, nextStart, lastDay) : 0;
  for (let start = nextStart; start <= lastDay; start = addDays(start, 7)) {
    const end = addDays(start, 6) < lastDay ? addDays(start, 6) : lastDay;
    nextWeeks.push({
      start,
      end,
      amount: Math.round((futurePool * weightBetween(w, start, end)) / futureWeight),
    });
  }

  return {
    period,
    payday,
    lastDay,
    spendable,
    reserved,
    recurringReserved,
    recurringDue,
    available,
    weekStart,
    weekEnd,
    weekAllowance,
    weekSpent,
    weekRemaining,
    nextWeeks,
    weighting,
  };
}

// ---------- Per-day limits ----------

export interface DayLimit {
  /** The day's share of its week's day-to-day money, as planned when the week began. */
  limit: number;
  /** Day-to-day spending that day (planned items, recurring payments excluded). */
  spent: number;
  over: boolean;
}

/** The week's plan as it stood on its first day: a function from date to that day's limit. */
function weekPlan(data: AppData, monday: string): ((date: string) => number | undefined) | null {
  const tracking = data.settings.trackingStart;
  const first = tracking && tracking > monday ? tracking : monday;
  if (first > addDays(monday, 6)) return null;
  const before = { ...data, transactions: data.transactions.filter((t) => t.date < first) };

  if (data.budget.mode === 'balance') {
    const plan = balancePlan(before, first);
    if (!plan) return null;
    const w = plan.weighting.weights;
    const total = weightBetween(w, plan.weekStart, plan.weekEnd);
    if (total <= 0) return null;
    return (date) =>
      date >= plan.weekStart && date <= plan.weekEnd
        ? Math.round((plan.weekAllowance * w[parseISODate(date)!.getDay()]) / total)
        : undefined;
  }
  const week = allowance(before, periodOf(data.settings, first), first);
  if (!week) return null;
  const days = daysBetween(week.weekStart, week.weekEnd) + 1;
  return (date) =>
    date >= week.weekStart && date <= week.weekEnd ? Math.round(week.weekAllowance / days) : undefined;
}

/**
 * For each date, its limit and day-to-day spending; dates without a plan (before tracking,
 * no budget, after the expected payday) are left out.
 */
/**
 * Week plans depend on the whole data set; the list asks again on every render (search, menus),
 * so they are kept for as long as the data object is the same.
 */
const weekPlans = new WeakMap<AppData, Map<string, ReturnType<typeof weekPlan>>>();

export function dayLimits(data: AppData, dates: string[]): Map<string, DayLimit> {
  let plans = weekPlans.get(data);
  if (!plans) {
    plans = new Map();
    weekPlans.set(data, plans);
  }
  const wanted = new Set(dates);
  // Day-to-day spending of the asked days, gathered in one pass over the transactions.
  const spentOn = new Map<string, number>();
  for (const t of data.transactions) {
    if (t.type !== 'expense' || !wanted.has(t.date) || dailyExclusion(data, t) !== null) continue;
    spentOn.set(t.date, (spentOn.get(t.date) ?? 0) + t.amount);
  }
  const result = new Map<string, DayLimit>();
  for (const date of wanted) {
    const monday = mondayOf(date);
    if (!plans.has(monday)) plans.set(monday, weekPlan(data, monday));
    const limit = plans.get(monday)?.(date);
    if (limit === undefined) continue;
    const spent = spentOn.get(date) ?? 0;
    result.set(date, { limit, spent, over: spent > Math.max(limit, 0) });
  }
  return result;
}

// ---------- Category limits ----------

export type LimitStatus = 'ok' | 'warning' | 'over';

export const WARNING_RATIO = 0.8;

export function limitStatus(spent: number, limit: number): LimitStatus {
  if (limit <= 0) return 'ok';
  if (spent > limit) return 'over';
  return spent >= limit * WARNING_RATIO ? 'warning' : 'ok';
}

export interface CategoryLimit {
  categoryId: string;
  limit: number;
  spent: number;
  status: LimitStatus;
}

export function categoryLimits(data: AppData, period: Period): CategoryLimit[] {
  const expenses = expensesIn(data, period.start, period.end);
  return Object.entries(data.budget.categoryLimits).map(([categoryId, limit]) => {
    const spent = expenses
      .filter((t) => parentCategoryId(data, t.categoryId) === categoryId)
      .reduce((sum, t) => sum + t.amount, 0);
    return { categoryId, limit, spent, status: limitStatus(spent, limit) };
  });
}

/** Limits (total budget = null id) that moved to a worse status between two states. */
export function newlyCrossed(
  before: AppData,
  after: AppData,
  period: Period,
): { categoryId: string | null; status: LimitStatus; spent: number; limit: number }[] {
  const rank: Record<LimitStatus, number> = { ok: 0, warning: 1, over: 2 };
  const result: { categoryId: string | null; status: LimitStatus; spent: number; limit: number }[] = [];

  if (after.budget.mode !== 'balance' && hasBudget(after, period)) {
    const previous = budgetSummary(before, period);
    const was = hasBudget(before, period) ? limitStatus(previous.spent, previous.total) : 'ok';
    const { spent, total } = budgetSummary(after, period);
    const now = limitStatus(spent, total);
    if (rank[now] > rank[was]) result.push({ categoryId: null, status: now, spent, limit: total });
  }
  const previous = new Map(categoryLimits(before, period).map((l) => [l.categoryId, l.status]));
  for (const l of categoryLimits(after, period)) {
    if (rank[l.status] > rank[previous.get(l.categoryId) ?? 'ok']) {
      result.push({ categoryId: l.categoryId, status: l.status, spent: l.spent, limit: l.limit });
    }
  }
  return result;
}

// ---------- Editing ----------

function validAmount(amount: number): number {
  if (!Number.isInteger(amount) || amount < 0 || amount > MAX_AMOUNT) {
    throw new ValidationError('Số tiền không hợp lệ.');
  }
  return amount;
}

function withBudget(data: AppData, patch: Partial<BudgetSettings>): AppData {
  return { ...data, budget: { ...data.budget, ...patch } };
}

export function setBudgetMode(data: AppData, mode: BudgetSettings['mode']): AppData {
  return withBudget(data, { mode });
}

export function setWeeklyFlexible(data: AppData, amount: number): AppData {
  return withBudget(data, { weeklyFlexible: validAmount(amount) });
}

export function setBudgetTotal(data: AppData, total: number): AppData {
  return withBudget(data, { total: validAmount(total) });
}

/** Sets an estimate; 0 or null removes it. */
export function setFixedEstimate(data: AppData, categoryId: string, amount: number | null): AppData {
  const fixedEstimates = { ...data.budget.fixedEstimates };
  if (!amount) delete fixedEstimates[categoryId];
  else fixedEstimates[categoryId] = validAmount(amount);
  return withBudget(data, { fixedEstimates });
}

/** Sets a plan for one period only; 0 or null removes it. */
export function setPeriodEstimate(
  data: AppData,
  periodKey: string,
  categoryId: string,
  amount: number | null,
): AppData {
  const forPeriod = { ...(data.budget.periodEstimates[periodKey] ?? {}) };
  if (!amount) delete forPeriod[categoryId];
  else forPeriod[categoryId] = validAmount(amount);
  const periodEstimates = { ...data.budget.periodEstimates };
  if (Object.keys(forPeriod).length > 0) periodEstimates[periodKey] = forPeriod;
  else delete periodEstimates[periodKey];
  return withBudget(data, { periodEstimates });
}

export function setDayWeighting(
  data: AppData,
  dayWeighting: BudgetSettings['dayWeighting'],
  weekendShare: number = data.budget.weekendShare,
): AppData {
  if (!(weekendShare >= 0 && weekendShare <= 1)) {
    throw new ValidationError('Tỉ lệ cuối tuần phải từ 0% đến 100%.');
  }
  return withBudget(data, { dayWeighting, weekendShare });
}

/** Sets a limit; 0 or null removes it. */
export function setCategoryLimit(data: AppData, categoryId: string, amount: number | null): AppData {
  const limits = { ...data.budget.categoryLimits };
  if (!amount) delete limits[categoryId];
  else limits[categoryId] = validAmount(amount);
  return withBudget(data, { categoryLimits: limits });
}

/** Sets a total for one period only; null removes it so the usual total applies. */
export function setPeriodTotal(data: AppData, periodKey: string, amount: number | null): AppData {
  const totalOverrides = { ...data.budget.totalOverrides };
  if (amount === null) delete totalOverrides[periodKey];
  else totalOverrides[periodKey] = validAmount(amount);
  return withBudget(data, { totalOverrides });
}

export function setFixedDone(data: AppData, periodKey: string, itemId: string, done: boolean): AppData {
  const current = new Set(data.budget.fixedDone[periodKey] ?? []);
  if (done) current.add(itemId);
  else current.delete(itemId);
  const fixedDone = { ...data.budget.fixedDone };
  if (current.size > 0) fixedDone[periodKey] = [...current];
  else delete fixedDone[periodKey];
  return withBudget(data, { fixedDone });
}
