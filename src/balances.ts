import { parseISODate, todayISO } from './dates';
import { unbilledInstallments } from './installments';
import { newId } from './id';
import { addDays, periodOf } from './periods';
import { baseName, isSpendable } from './sources';
import { addTransaction } from './transactions';
import type { AppData, Transaction } from './types';

/** Current balance of every account: opening balance + income − expense ± transfers. */
export function accountBalances(data: AppData): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const source of data.sources) balances[source.id] = source.openingBalance;
  const add = (id: string | undefined, delta: number) => {
    if (id !== undefined && id in balances) balances[id] += delta;
  };
  for (const t of data.transactions) {
    if (t.type === 'income') add(t.sourceId, t.amount);
    else if (t.type === 'expense') add(t.sourceId, -t.amount);
    else {
      add(t.sourceId, -t.amount);
      add(t.toSourceId, t.amount);
    }
  }
  return balances;
}

export interface Totals {
  /** Everything owned minus debts on credit accounts. */
  netWorth: number;
  /** Accounts used for day-to-day spending, credit debts included. */
  spendable: number;
  /** Savings, investments and reserve accounts that are not for spending. */
  setAside: number;
  /** Money others owe you (lent out). */
  lentOut: number;
}

export function totals(data: AppData, today: string = todayISO()): Totals {
  const balances = accountBalances(data);
  let netWorth = 0;
  let spendable = 0;
  let lentOut = 0;
  for (const source of data.sources) {
    const balance = balances[source.id];
    netWorth += balance;
    if (isSpendable(source)) {
      spendable += balance;
      // Instalment parts not billed yet are owed, but not out of this period's money.
      if (source.kind === 'credit_card' || source.kind === 'paylater') spendable += unbilledInstallments(data, source.id, today);
    }
    // What you owe a person is money you cannot spend; what they owe you is not in hand yet.
    else if (source.kind === 'person') {
      spendable += Math.min(balance, 0);
      lentOut += Math.max(balance, 0);
    }
  }
  return { netWorth, spendable, setAside: netWorth - spendable - lentOut, lentOut };
}

/** Combined balance of accounts that share a base name ("VCB" + "VCB – Dự phòng"). */
export function groupedBalances(data: AppData): { name: string; total: number; count: number }[] {
  const balances = accountBalances(data);
  const groups = new Map<string, { name: string; total: number; count: number }>();
  for (const source of data.sources) {
    if (source.archived || source.kind === 'person') continue;
    const name = baseName(source.name);
    const key = name.toLowerCase();
    const group = groups.get(key) ?? { name, total: 0, count: 0 };
    group.total += balances[source.id];
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()].filter((g) => g.count > 1);
}

export type TransferKind = 'move' | 'save' | 'withdraw' | 'repay' | 'debt';

/**
 * What a transfer means for spending money: moving it aside (save), taking it back
 * (withdraw), paying off a card (repay), or just moving between spending accounts.
 */
export function transferKind(data: AppData, t: Transaction): TransferKind {
  const from = data.sources.find((s) => s.id === t.sourceId);
  const to = data.sources.find((s) => s.id === t.toSourceId);
  if (!from || !to) return 'move';
  if (from.kind === 'person' || to.kind === 'person') return 'debt';
  const fromSpend = isSpendable(from);
  const toSpend = isSpendable(to);
  if (fromSpend && !toSpend) return 'save';
  if (!fromSpend && toSpend) return to.kind === 'credit_card' || to.kind === 'paylater' ? 'repay' : 'withdraw';
  if (to.kind === 'credit_card' || to.kind === 'paylater') return 'repay';
  return 'move';
}

/** List label for a transfer, named after where the money goes or comes from. */
export function transferLabel(data: AppData, t: Transaction): string {
  const from = data.sources.find((s) => s.id === t.sourceId);
  const to = data.sources.find((s) => s.id === t.toSourceId);
  switch (transferKind(data, t)) {
    case 'save':
      return to?.kind === 'savings' ? 'Gửi tiết kiệm' : to?.kind === 'investment' ? 'Đầu tư thêm' : 'Để dành dự phòng';
    case 'withdraw':
      return from?.kind === 'savings' ? 'Rút tiết kiệm' : from?.kind === 'investment' ? 'Rút đầu tư' : 'Lấy từ dự phòng';
    case 'repay':
      return 'Trả nợ thẻ/ví';
    default:
      return 'Chuyển tiền';
  }
}

/** Money moved aside minus money taken back, over some transactions. */
export function netSaved(data: AppData, transactions: Transaction[]): number {
  let net = 0;
  for (const t of transactions) {
    if (t.type !== 'transfer') continue;
    const kind = transferKind(data, t);
    if (kind === 'save') net += t.amount;
    else if (kind === 'withdraw') net -= t.amount;
  }
  return net;
}

/** Automatic card payments recorded but not yet made, leaving / entering an account. */
export function pendingOut(data: AppData, sourceId: string): number {
  return data.transactions
    .filter((t) => t.pending && t.sourceId === sourceId)
    .reduce((sum, t) => sum + t.amount, 0);
}

export function pendingIn(data: AppData, sourceId: string): number {
  return data.transactions
    .filter((t) => t.pending && t.toSourceId === sourceId)
    .reduce((sum, t) => sum + t.amount, 0);
}

/**
 * The balance the bank / wallet app shows: pending automatic card payments are already
 * taken off in this app but have not left the real account yet.
 */
export function realBalance(data: AppData, sourceId: string): number {
  return (accountBalances(data)[sourceId] ?? 0) + pendingOut(data, sourceId) - pendingIn(data, sourceId);
}

export const ADJUSTMENT_NOTE = 'Điều chỉnh số dư';

export function hasTransactions(data: AppData, sourceId: string): boolean {
  return data.transactions.some((t) => t.sourceId === sourceId || t.toSourceId === sourceId);
}

/**
 * Brings an account to the balance the user actually sees (e.g. MoMo after Túi Thần Tài
 * interest) by recording the difference: a gain as income "Lãi & lợi nhuận", a loss as an
 * expense "Khác". Earlier adjustments of the same account in the same week (and spending
 * period) are folded into this one, so daily corrections leave one line per week.
 * Returns the input unchanged when there is no difference.
 */
export function adjustBalance(
  data: AppData,
  sourceId: string,
  actualBalance: number,
  date: string,
  id: string = newId(),
): AppData {
  const difference = actualBalance - realBalance(data, sourceId);
  if (difference === 0) return data;
  // With no history yet there is nothing to explain: just correct the starting balance.
  if (!hasTransactions(data, sourceId)) {
    return {
      ...data,
      sources: data.sources.map((s) =>
        s.id === sourceId ? { ...s, openingBalance: actualBalance } : s,
      ),
    };
  }
  const group = adjustmentGroup(data, sourceId, date);
  const earlier = data.transactions.filter(
    (t) => isAdjustment(t) && t.date <= date && adjustmentGroup(data, t.sourceId, t.date) === group,
  );
  const net = earlier.reduce((sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount), difference);
  const rest = earlier.length > 0 ? { ...data, transactions: data.transactions.filter((t) => !earlier.includes(t)) } : data;
  if (net === 0) return rest;
  return addTransaction(
    rest,
    {
      type: net > 0 ? 'income' : 'expense',
      amount: Math.abs(net),
      date,
      categoryId: net > 0 ? 'interest' : 'other',
      sourceId,
      note: ADJUSTMENT_NOTE,
    },
    id,
  );
}

/** Adjustments fold together per account, week (Monday first) and spending period. */
function adjustmentGroup(data: AppData, sourceId: string, date: string): string {
  const weekStart = addDays(date, -((parseISODate(date)!.getDay() + 6) % 7));
  return `${sourceId}|${weekStart}|${periodOf(data.settings, date).key}`;
}

/**
 * Folds adjustments recorded before folding existed: each group with several lines becomes
 * one net line, kept on the latest one's id and date. Returns the input when nothing folds.
 */
export function foldAdjustments(data: AppData): AppData {
  const groups = new Map<string, Transaction[]>();
  for (const t of data.transactions) {
    if (!isAdjustment(t)) continue;
    const key = adjustmentGroup(data, t.sourceId, t.date);
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const replace = new Map<string, Transaction | null>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const latest = group.reduce((a, b) => (b.date >= a.date ? b : a));
    const net = group.reduce((sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount), 0);
    for (const t of group) replace.set(t.id, null);
    if (net !== 0) {
      replace.set(latest.id, {
        ...latest,
        type: net > 0 ? 'income' : 'expense',
        amount: Math.abs(net),
        categoryId: net > 0 ? 'interest' : 'other',
      });
    }
  }
  if (replace.size === 0) return data;
  return {
    ...data,
    transactions: data.transactions.flatMap((t) => {
      if (!replace.has(t.id)) return [t];
      const kept = replace.get(t.id);
      return kept ? [kept] : [];
    }),
  };
}

function isAdjustment(t: Transaction): boolean {
  return (
    t.note === ADJUSTMENT_NOTE &&
    ((t.type === 'income' && t.categoryId === 'interest') || (t.type === 'expense' && t.categoryId === 'other'))
  );
}
