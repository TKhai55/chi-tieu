import { accountBalances } from './balances';
import { daysBetween, addDays } from './periods';
import { dayInMonth } from './statements';
import { addTransaction } from './transactions';
import type { AppData, Source, TermDeposit } from './types';

export const TERM_MONTHS = [1, 3, 6, 9, 12, 13, 18, 24, 36];
/** Days before maturity the reminder starts. */
export const TERM_NOTICE_DAYS = 3;

/** The day the deposit matures: the same day of the month, `months` later (clamped). */
export function maturityDate(term: TermDeposit): string {
  return dayInMonth(term.start, term.months, Number(term.start.slice(8)));
}

/** Simple interest on the balance for the term's actual days (banks count a 365-day year). */
export function termInterest(principal: number, term: TermDeposit): number {
  const days = daysBetween(term.start, maturityDate(term));
  return Math.round((principal * term.rate * days) / 100 / 365);
}

export interface TermStatus {
  account: Source;
  principal: number;
  maturity: string;
  interest: number;
  daysLeft: number;
}

export function termStatus(data: AppData, account: Source, today: string): TermStatus | null {
  if (!account.term || account.archived) return null;
  const principal = Math.max(accountBalances(data)[account.id] ?? 0, 0);
  const maturity = maturityDate(account.term);
  return { account, principal, maturity, interest: termInterest(principal, account.term), daysLeft: daysBetween(today, maturity) };
}

/** Deposits maturing within a few days, or already matured and not handled yet. */
export function maturingDeposits(data: AppData, today: string): TermStatus[] {
  return data.sources
    .map((s) => termStatus(data, s, today))
    .filter((t): t is TermStatus => !!t && t.daysLeft <= TERM_NOTICE_DAYS);
}

function recordInterest(data: AppData, status: TermStatus): AppData {
  if (status.interest <= 0) return data;
  return addTransaction(data, {
    type: 'income',
    amount: status.interest,
    date: status.maturity,
    categoryId: 'interest',
    sourceId: status.account.id,
    note: `Lãi kỳ hạn ${status.account.term!.months} tháng`,
  });
}

/** Rolls over: the interest goes into the deposit and a new term starts on the maturity day. */
export function renewDeposit(data: AppData, accountId: string, today: string): AppData {
  const status = termStatus(data, data.sources.find((s) => s.id === accountId)!, today)!;
  const next = recordInterest(data, status);
  return {
    ...next,
    sources: next.sources.map((s) => (s.id === accountId ? { ...s, term: { ...s.term!, start: status.maturity } } : s)),
  };
}

/** Closes the term: the interest is recorded and the account is plain savings again. */
export function settleDeposit(data: AppData, accountId: string, today: string): AppData {
  const status = termStatus(data, data.sources.find((s) => s.id === accountId)!, today)!;
  const next = recordInterest(data, status);
  return {
    ...next,
    sources: next.sources.map((s) => {
      if (s.id !== accountId) return s;
      const { term: _term, ...rest } = s;
      return rest;
    }),
  };
}

/** The day before maturity, for "từ ngày" texts. */
export function noticeFrom(term: TermDeposit): string {
  return addDays(maturityDate(term), -TERM_NOTICE_DAYS);
}
