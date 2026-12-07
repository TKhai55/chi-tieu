import { parseISODate } from './dates';
import { daysBetween } from './periods';
import { isCredit } from './sources';
import { unbilledInstallments } from './installments';
import { addTransaction } from './transactions';
import type { AppData, Source } from './types';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** The `day` of the month that is `offset` months from `date`'s month, clamped to its length. */
export function dayInMonth(date: string, offset: number, day: number): string {
  const d = parseISODate(date)!;
  const first = new Date(d.getFullYear(), d.getMonth() + offset, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return `${first.getFullYear()}-${pad(first.getMonth() + 1)}-${pad(Math.min(day, last))}`;
}

/** Last statement that has closed before `today` (a statement closes at the end of its day). */
export function lastStatementDate(statementDay: number, today: string): string {
  const thisMonth = dayInMonth(today, 0, statementDay);
  return thisMonth < today ? thisMonth : dayInMonth(today, -1, statementDay);
}

/** The statement date before `statementDate`. */
export function previousStatementDate(statementDay: number, statementDate: string): string {
  return dayInMonth(statementDate, -1, statementDay);
}

/** Pay-by date: the first `dueDay` after the statement (same month when it comes later). */
export function dueDateFor(dueDay: number, statementDate: string): string {
  const sameMonth = dayInMonth(statementDate, 0, dueDay);
  return sameMonth > statementDate ? sameMonth : dayInMonth(statementDate, 1, dueDay);
}

/**
 * Card balance at the end of a day, as the bank sees it (pending automatic payments excluded).
 * The opening debt is counted from the day tracking started: when it was spent is unknown,
 * so it belongs to the cycle that was open then.
 */
export function balanceAt(data: AppData, cardId: string, date: string): number {
  const card = data.sources.find((s) => s.id === cardId);
  const tracking = data.settings.trackingStart;
  let balance = !tracking || date >= tracking ? (card?.openingBalance ?? 0) : 0;
  for (const t of data.transactions) {
    if (t.date > date || t.pending) continue;
    if (t.type === 'expense' && t.sourceId === cardId) balance -= t.amount;
    else if (t.type === 'income' && t.sourceId === cardId) balance += t.amount;
    else if (t.type === 'transfer') {
      if (t.sourceId === cardId) balance -= t.amount;
      if (t.toSourceId === cardId) balance += t.amount;
    }
  }
  return balance;
}

export interface StatementInfo {
  /** Statement that closed most recently. */
  statementDate: string;
  /** Owed at that statement. */
  amount: number;
  /** Paid in since then (transfers in, refunds/cashback). */
  paid: number;
  remaining: number;
  dueDate: string | null;
  /** Days until due (negative = overdue); null without a due day. */
  daysLeft: number | null;
  /** The open cycle: day after the last statement → next statement. */
  cycleStart: string;
  cycleEnd: string;
  cycleSpent: number;
  /** Owed now beyond the last statement: what the next statement will ask for so far. */
  cycleOwed: number;
  /** Pay-by date of the open cycle's statement; null without a due day. */
  cycleDueDate: string | null;
}

export function statementInfo(data: AppData, card: Source, today: string): StatementInfo | null {
  if (!isCredit(card.kind) || !card.statementDay) return null;
  const statementDate = lastStatementDate(card.statementDay, today);
  // Instalment parts come on the statement they are billed on, not all at once.
  const amount = Math.max(-balanceAt(data, card.id, statementDate) - unbilledInstallments(data, card.id, statementDate), 0);
  let paid = 0;
  let cycleSpent = 0;
  for (const t of data.transactions) {
    if (t.date <= statementDate || t.date > today || t.pending) continue;
    if (t.type === 'transfer' && t.toSourceId === card.id) paid += t.amount;
    if (t.type === 'income' && t.sourceId === card.id) paid += t.amount;
    if (t.type === 'expense' && t.sourceId === card.id) cycleSpent += t.amount;
  }
  const dueDate = card.dueDay ? dueDateFor(card.dueDay, statementDate) : null;
  const remaining = Math.max(amount - paid, 0);
  const cycleEnd = dayInMonth(statementDate, 1, card.statementDay);
  const owedNow = Math.max(-balanceAt(data, card.id, today) - unbilledInstallments(data, card.id, today), 0);
  return {
    statementDate,
    amount,
    paid,
    remaining,
    dueDate,
    daysLeft: dueDate ? daysBetween(today, dueDate) : null,
    cycleStart: nextDay(statementDate),
    cycleEnd,
    cycleSpent,
    cycleOwed: Math.max(owedNow - remaining, 0),
    cycleDueDate: card.dueDay ? dueDateFor(card.dueDay, cycleEnd) : null,
  };
}

function nextDay(iso: string): string {
  const d = parseISODate(iso)!;
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Start reminding this many days before the due date. */
export const REMIND_DAYS = 5;

/** Cards with an unpaid statement due within a few days, or overdue. */
export function paymentReminders(data: AppData, today: string): { card: Source; info: StatementInfo }[] {
  return data.sources
    .filter((s) => !s.archived && isCredit(s.kind))
    .map((card) => ({ card, info: statementInfo(data, card, today) }))
    .filter(
      (x): x is { card: Source; info: StatementInfo } =>
        x.info !== null && x.info.remaining > 0 && x.info.daysLeft !== null && x.info.daysLeft <= REMIND_DAYS,
    );
}

/** How many past statements are checked for an unrecorded fee. */
const FEE_LOOKBACK = 3;

/**
 * Adds the fixed per-period fee (e.g. MoMo pay-later 30k) on each closed statement whose
 * period had card spending, once. A fee the user deletes is not added again, because its
 * statement date stays in `feeCharged`. Only periods since tracking started are considered.
 */
export function applyCardFees(data: AppData, today: string): { data: AppData; charged: { card: Source; amount: number }[] } {
  let next = data;
  const charged: { card: Source; amount: number }[] = [];
  const tracking = data.settings.trackingStart ?? '0000-00-00';
  for (const card of data.sources) {
    if (card.archived || !isCredit(card.kind) || !card.statementDay || !card.periodFee) continue;
    let end = lastStatementDate(card.statementDay, today);
    for (let i = 0; i < FEE_LOOKBACK && end >= tracking; i++, end = previousStatementDate(card.statementDay, end)) {
      const done = next.sources.find((s) => s.id === card.id)?.feeCharged ?? [];
      if (done.includes(end)) continue;
      const start = previousStatementDate(card.statementDay, end);
      const used = next.transactions.some(
        (t) => t.type === 'expense' && t.sourceId === card.id && !t.feeFor && t.date > start && t.date <= end,
      );
      if (!used) continue;
      const feeId = `${card.id}:fee:${end}`;
      next = addTransaction(
        next,
        {
          type: 'expense',
          amount: card.periodFee,
          date: end,
          categoryId:
            card.kind === 'paylater' && next.subcategories.some((s) => s.id === 'fees.paylater' && !s.hidden)
              ? 'fees.paylater'
              : 'fees',
          sourceId: card.id,
          note: `Phí kỳ sao kê ${end.slice(8)}/${end.slice(5, 7)} (tự ghi)`,
        },
        feeId,
      );
      next = {
        ...next,
        transactions: next.transactions.map((t) => (t.id === feeId ? { ...t, feeFor: `${card.id}:${end}` } : t)),
        sources: next.sources.map((s) => (s.id === card.id ? { ...s, feeCharged: [...done, end] } : s)),
      };
      charged.push({ card, amount: card.periodFee });
    }
  }
  return { data: next, charged };
}
