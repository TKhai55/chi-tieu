import { MAX_AMOUNT } from './amount';
import { accountBalances } from './balances';
import { parseISODate } from './dates';
import { ValidationError } from './errors';
import { newId } from './id';
import { daysBetween } from './periods';
import { addSource, updateSource } from './sources';
import { addTransaction, type TransactionInput } from './transactions';
import type { AppData, Source, Transaction } from './types';

/** Stands for someone typed in a form or quick entry who has no debt book yet. */
export const NEW_PERSON_ID = '__new_person__';

export function people(data: AppData, includeArchived = false): Source[] {
  return data.sources.filter((s) => s.kind === 'person' && (includeArchived || !s.archived));
}

export interface DebtTotals {
  /** What others owe you. */
  owedToYou: number;
  /** What you owe others. */
  youOwe: number;
}

export function debtTotals(data: AppData): DebtTotals {
  const balances = accountBalances(data);
  let owedToYou = 0;
  let youOwe = 0;
  for (const p of people(data)) {
    const b = balances[p.id];
    if (b > 0) owedToYou += b;
    else youOwe -= b;
  }
  return { owedToYou, youOwe };
}

/**
 * Adds a person's debt book. `owed` > 0: they already owe you; < 0: you already owe them.
 */
export function addPerson(
  data: AppData,
  input: { name: string; owed: number; dueDate?: string },
  id: string = newId(),
): AppData {
  const added = addSource(data, { name: input.name, kind: 'person', openingBalance: input.owed }, id);
  return input.dueDate ? setPersonDue(added, id, input.dueDate) : added;
}

/** Fixes a person's name or the debt from before the app (`owed` signed as in addPerson). */
export function updatePerson(data: AppData, id: string, input: { name: string; owed: number }): AppData {
  return updateSource(data, id, { name: input.name, kind: 'person', openingBalance: input.owed });
}

/** How many records a person's book holds, to say what deleting it takes away. */
export function personTransactionCount(data: AppData, id: string): number {
  return data.transactions.filter((t) => t.sourceId === id || t.toSourceId === id).length;
}

/**
 * Deletes a person's book entered by mistake, with every record involving them (and repeats
 * or shortcuts to them), as if it never existed: your own accounts' balances are recomputed.
 */
export function deletePerson(data: AppData, id: string): AppData {
  const other = (x: { sourceId: string; toSourceId?: string }) => x.sourceId !== id && x.toSourceId !== id;
  return {
    ...data,
    sources: data.sources.filter((s) => s.id !== id),
    transactions: data.transactions.filter(other),
    recurring: data.recurring.filter(other),
    templates: data.templates.filter(other),
  };
}

/** Sets (or with null clears) the agreed payback date. */
export function setPersonDue(data: AppData, id: string, dueDate: string | null): AppData {
  if (dueDate !== null && !parseISODate(dueDate)) throw new ValidationError('Ngày hẹn trả không hợp lệ.');
  return {
    ...data,
    sources: data.sources.map((s) => {
      if (s.id !== id) return s;
      const { dueDate: _old, ...rest } = s;
      return dueDate ? { ...rest, dueDate } : rest;
    }),
  };
}

/** The person's balance just before a transaction (by date, then order entered). */
function balanceBefore(data: AppData, personId: string, t: Transaction): number {
  const person = data.sources.find((s) => s.id === personId);
  let balance = person?.openingBalance ?? 0;
  const position = data.transactions.indexOf(t);
  data.transactions.forEach((x, i) => {
    const earlier = x.date < t.date || (x.date === t.date && i < position);
    if (!earlier || x.type !== 'transfer') return;
    if (x.toSourceId === personId) balance += x.amount;
    if (x.sourceId === personId) balance -= x.amount;
  });
  return balance;
}

/**
 * "Cho Nam vay" / "Trả nợ Nam" when money goes to a person, "Nam trả nợ" / "Vay Nam" when it
 * comes from them, depending on who owed whom before. Null when no person is involved.
 */
export function debtTransferLabel(data: AppData, t: Transaction): string | null {
  if (t.type !== 'transfer') return null;
  const to = data.sources.find((s) => s.id === t.toSourceId);
  const from = data.sources.find((s) => s.id === t.sourceId);
  if (to?.kind === 'person') {
    return balanceBefore(data, to.id, t) < 0 ? `Trả nợ ${to.name}` : `Cho ${to.name} vay`;
  }
  if (from?.kind === 'person') {
    return balanceBefore(data, from.id, t) > 0 ? `${from.name} trả nợ` : `Vay ${from.name}`;
  }
  return null;
}

export interface BillShare {
  personId: string;
  amount: number;
}

/**
 * Records a shared bill paid from one account: only `myShare` is your expense, and each
 * person's share becomes money they owe you (a transfer from the paying account to them).
 */
export function splitBill(data: AppData, bill: TransactionInput, myShare: number, shares: BillShare[]): AppData {
  if (bill.type !== 'expense') throw new ValidationError('Chỉ chia được khoản chi.');
  const others = shares.filter((s) => s.amount > 0);
  if (others.length === 0) throw new ValidationError('Chọn ít nhất một người để chia.');
  for (const s of [...others.map((o) => o.amount), myShare]) {
    if (!Number.isInteger(s) || s < 0 || s > MAX_AMOUNT) throw new ValidationError('Số tiền chia không hợp lệ.');
  }
  if (myShare + others.reduce((sum, s) => sum + s.amount, 0) !== bill.amount) {
    throw new ValidationError('Tổng các phần phải bằng số tiền của hoá đơn.');
  }
  const ids = new Set(others.map((s) => s.personId));
  if (ids.size !== others.length || others.some((s) => !people(data).some((p) => p.id === s.personId))) {
    throw new ValidationError('Người chia không hợp lệ.');
  }
  const note = bill.note.trim() ? `Chia bill: ${bill.note.trim()}` : 'Chia bill';
  // My share is part of the bill in VND; the foreign amount was for the whole bill.
  const { foreign: _foreign, ...mine } = bill;
  let next = myShare > 0 ? addTransaction(data, { ...mine, amount: myShare }) : data;
  for (const s of others) {
    next = addTransaction(next, {
      type: 'transfer',
      amount: s.amount,
      date: bill.date,
      categoryId: '',
      sourceId: bill.sourceId,
      toSourceId: s.personId,
      note,
    });
  }
  return next;
}

/** Equal shares of `total` for `count` people, the remainder (đồng lẻ) going to the first. */
export function equalShares(total: number, count: number): number[] {
  const base = Math.floor(total / count / 1000) * 1000;
  const shares = Array(count).fill(base);
  shares[0] += total - base * count;
  return shares;
}

/** Days before the agreed date to start reminding. */
export const DEBT_REMIND_DAYS = 3;

export function debtReminders(
  data: AppData,
  today: string,
): { person: Source; balance: number; daysLeft: number }[] {
  const balances = accountBalances(data);
  return people(data)
    .filter((p) => p.dueDate && balances[p.id] !== 0)
    .map((p) => ({ person: p, balance: balances[p.id], daysLeft: daysBetween(today, p.dueDate!) }))
    .filter((r) => r.daysLeft <= DEBT_REMIND_DAYS)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

export type DebtAction = 'lend' | 'repay' | 'borrow' | 'collect';

/**
 * Paying back (or being paid back) more than the book shows means the debt was never
 * recorded, e.g. it is older than the app. That part is added to the person's starting
 * balance, so the payment settles it instead of turning into a new loan the other way.
 */
export function unrecordedDebt(
  data: AppData,
  personId: string,
  action: DebtAction,
  amount: number,
  /** A saved payment being edited: the book is read without it. */
  exceptId?: string,
): number {
  if (action !== 'repay' && action !== 'collect') return 0;
  const book = exceptId ? { ...data, transactions: data.transactions.filter((t) => t.id !== exceptId) } : data;
  const balance = accountBalances(book)[personId] ?? 0;
  const owed = action === 'repay' ? Math.max(-balance, 0) : Math.max(balance, 0);
  return Math.max(amount - owed, 0);
}

export function recordUnrecordedDebt(
  data: AppData,
  personId: string,
  action: DebtAction,
  amount: number,
  exceptId?: string,
): AppData {
  const missing = unrecordedDebt(data, personId, action, amount, exceptId);
  if (missing === 0) return data;
  const delta = action === 'repay' ? -missing : missing;
  return {
    ...data,
    sources: data.sources.map((s) => (s.id === personId ? { ...s, openingBalance: s.openingBalance + delta } : s)),
  };
}

/** What the part paid beyond the recorded debt is: an older debt, or interest. */
export type DebtExcess = 'old_debt' | 'interest';

function interestExpenseCategory(data: AppData): string {
  return data.subcategories.some((s) => s.id === 'fees.interest' && !s.hidden) ? 'fees.interest' : 'fees';
}

/**
 * Records a repayment or collection. Beyond what the book shows, the extra is either an older
 * debt (added to the book first) or interest: then only the debt is settled by the transfer and
 * the rest is income "Lãi" (collecting) or the expense "Lãi vay" (repaying) on your own account.
 */
export function recordDebtPayment(
  data: AppData,
  input: TransactionInput,
  personId: string,
  action: DebtAction,
  excess: DebtExcess,
  id: string = newId(),
): AppData {
  const extra = unrecordedDebt(data, personId, action, input.amount);
  if (extra === 0 || excess === 'old_debt') {
    return addTransaction(recordUnrecordedDebt(data, personId, action, input.amount), input, id);
  }
  const name = data.sources.find((s) => s.id === personId)?.name ?? '';
  const collecting = action === 'collect';
  const principal = input.amount - extra;
  const next = principal > 0 ? addTransaction(data, { ...input, amount: principal }, id) : data;
  return addTransaction(next, {
    type: collecting ? 'income' : 'expense',
    amount: extra,
    date: input.date,
    categoryId: collecting ? 'interest' : interestExpenseCategory(data),
    sourceId: collecting ? (input.toSourceId ?? '') : input.sourceId,
    note: collecting ? `Lãi ${name} trả` : `Lãi vay trả ${name}`,
  });
}

/**
 * Lets a debt go without money moving: what they owed you becomes a gift you gave
 * ("Quà tặng"), what you owed them a gift you received ("Được tặng").
 */
export function forgiveDebt(data: AppData, personId: string, date: string, id: string = newId()): AppData {
  const balance = accountBalances(data)[personId] ?? 0;
  if (balance === 0) return data;
  const name = data.sources.find((s) => s.id === personId)?.name ?? '';
  const next = addTransaction(
    data,
    {
      type: balance > 0 ? 'expense' : 'income',
      amount: Math.abs(balance),
      date,
      categoryId: balance > 0 ? 'gifts' : 'gifted',
      sourceId: personId,
      note: balance > 0 ? `Không đòi ${name} nữa` : `${name} xoá nợ cho bạn`,
    },
    id,
  );
  return {
    ...setPersonDue(next, personId, null),
    transactions: next.transactions.map((t) => (t.id === id ? { ...t, writeOff: true } : t)),
  };
}

/** Debts without an agreed date are brought up every this many days while unpaid. */
export const STALE_DEBT_DAYS = 30;
/** …and stay in the to-do card for a few days each time. */
const STALE_SHOW_DAYS = 3;

/** Last day anything happened with this person (tracking start when nothing did). */
export function lastDebtActivity(data: AppData, personId: string, today: string): string {
  let last = '';
  for (const t of data.transactions) {
    if ((t.sourceId === personId || t.toSourceId === personId) && t.date > last) last = t.date;
  }
  return last || data.settings.trackingStart || today;
}

/** Open debts with no agreed date and nothing happening for a month (every month after). */
export function staleDebts(data: AppData, today: string): { person: Source; balance: number; days: number }[] {
  const balances = accountBalances(data);
  return people(data)
    .filter((p) => !p.dueDate && balances[p.id] !== 0)
    .map((p) => ({ person: p, balance: balances[p.id], days: daysBetween(lastDebtActivity(data, p.id, today), today) }))
    .filter((r) => r.days >= STALE_DEBT_DAYS && r.days % STALE_DEBT_DAYS < STALE_SHOW_DAYS);
}

/** out: the money leaves your account for the person. */
export const DEBT_ACTIONS: { id: DebtAction; label: string; out: boolean }[] = [
  { id: 'lend', label: 'Cho vay', out: true },
  { id: 'collect', label: 'Thu nợ', out: false },
  { id: 'borrow', label: 'Đi vay', out: false },
  { id: 'repay', label: 'Trả nợ', out: true },
];

export function isDebtTransfer(data: AppData, input: Pick<TransactionInput, 'type' | 'sourceId' | 'toSourceId'>): boolean {
  if (input.type !== 'transfer') return false;
  const isPerson = (id?: string) => id === NEW_PERSON_ID || data.sources.some((s) => s.kind === 'person' && s.id === id);
  return isPerson(input.sourceId) || isPerson(input.toSourceId);
}

/**
 * Which debt action a transfer with a person is: for a saved one from who owed whom before it,
 * for a new one from the person's current balance.
 */
export function debtActionOf(data: AppData, input: TransactionInput, saved?: Transaction): DebtAction | null {
  if (!isDebtTransfer(data, input)) return null;
  const out =
    input.toSourceId === NEW_PERSON_ID || data.sources.some((s) => s.kind === 'person' && s.id === input.toSourceId);
  const personId = out ? input.toSourceId! : input.sourceId;
  const before = saved ? balanceBefore(data, personId, saved) : (accountBalances(data)[personId] ?? 0);
  if (out) return before < 0 ? 'repay' : 'lend';
  return before > 0 ? 'collect' : 'borrow';
}

/** "Cho Nam vay", "Trả nợ Nam", "Vay Nam", "Nam trả nợ" for a new transfer with a person. */
export function debtMoveLabel(data: AppData, input: TransactionInput): string | null {
  const action = debtActionOf(data, input);
  if (!action) return null;
  const personId = action === 'lend' || action === 'repay' ? input.toSourceId : input.sourceId;
  const name = data.sources.find((s) => s.id === personId)?.name ?? '';
  return { lend: `Cho ${name} vay`, repay: `Trả nợ ${name}`, borrow: `Vay ${name}`, collect: `${name} trả nợ` }[action];
}
