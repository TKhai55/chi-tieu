import { MAX_AMOUNT } from './amount';
import { categoryType } from './categories';
import { parseISODate } from './dates';
import { ValidationError } from './errors';
import { newId } from './id';
import { cardPayMode } from './sources';
import type { AppData, Transaction, TransactionType } from './types';

export type TransactionInput = Omit<Transaction, 'id'>;

function validate(data: AppData, input: TransactionInput, previous?: Transaction): TransactionInput {
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new ValidationError('Số tiền phải lớn hơn 0.');
  }
  if (input.amount > MAX_AMOUNT) throw new ValidationError('Số tiền quá lớn.');
  if (!parseISODate(input.date)) throw new ValidationError('Ngày không hợp lệ.');

  // An archived account is only allowed if the transaction already used it in that role.
  const usable = (id: string | undefined, previousId: string | undefined) => {
    const source = data.sources.find((s) => s.id === id);
    return !!source && (!source.archived || previousId === source.id);
  };

  if (input.type === 'transfer') {
    if (!usable(input.sourceId, previous?.sourceId)) {
      throw new ValidationError('Hãy chọn tài khoản chuyển đi.');
    }
    if (!usable(input.toSourceId, previous?.toSourceId)) {
      throw new ValidationError('Hãy chọn tài khoản nhận.');
    }
    if (input.sourceId === input.toSourceId) {
      throw new ValidationError('Tài khoản chuyển đi và nhận phải khác nhau.');
    }
    // Events track spending; transfers are not spending.
    const { eventId: _event, ...transfer } = input;
    return { ...transfer, categoryId: '', note: input.note.trim() };
  }

  const sub = data.subcategories.find((s) => s.id === input.categoryId);
  const topLevelId = sub ? sub.parentId : input.categoryId;
  const subUsable = !sub || !sub.hidden || previous?.categoryId === sub.id;
  if (categoryType(topLevelId) !== input.type || !subUsable) {
    throw new ValidationError('Hãy chọn danh mục.');
  }
  if (!usable(input.sourceId, previous?.sourceId)) {
    throw new ValidationError('Hãy chọn tài khoản.');
  }
  const { toSourceId: _ignored, eventId, ...rest } = input;
  // Only keep a link to an event that exists.
  const event = eventId ? data.events.find((e) => e.id === eventId) : undefined;
  return { ...rest, ...(event ? { eventId: event.id } : {}), note: input.note.trim() };
}

export const CARD_TRANSFER_NOTE = 'Tự chuyển để trả thẻ';

/** For a card expense whose card pays itself automatically: from which account to which card. */
export function autoCardPayment(
  data: AppData,
  t: Pick<Transaction, 'type' | 'sourceId'>,
): { from: string; to: string } | null {
  if (t.type !== 'expense') return null;
  const card = data.sources.find((s) => s.id === t.sourceId);
  if (!card || (card.kind !== 'credit_card' && card.kind !== 'paylater')) return null;
  if (!card.paymentSourceId || cardPayMode(card) !== 'auto') return null;
  const payer = data.sources.find((s) => s.id === card.paymentSourceId);
  if (!payer || payer.archived || payer.id === card.id) return null;
  return { from: payer.id, to: card.id };
}

/** Id of the automatic card payment for an expense (stable, so edits find it again). */
export function linkedTransferId(expenseId: string): string {
  return `${expenseId}:card`;
}

/**
 * Keeps an expense's automatic card payment in step with it: updated when the expense
 * changes, removed when it no longer applies, created when `create` allows it.
 */
function syncCardTransfer(data: AppData, expenseId: string, create: boolean): AppData {
  const expense = data.transactions.find((t) => t.id === expenseId);
  const linkedId = linkedTransferId(expenseId);
  const existing = data.transactions.find((t) => t.id === linkedId);
  const payment = expense ? autoCardPayment(data, expense) : null;

  if (!payment || !expense) {
    if (!existing) return data;
    return { ...data, transactions: data.transactions.filter((t) => t.id !== linkedId) };
  }
  const transfer: Transaction = {
    id: linkedId,
    type: 'transfer',
    amount: expense.amount,
    date: expense.date,
    categoryId: '',
    sourceId: payment.from,
    toSourceId: payment.to,
    note: CARD_TRANSFER_NOTE,
    linkedExpenseId: expenseId,
    pending: existing ? (existing.pending ?? false) : true,
  };
  if (existing) {
    return {
      ...data,
      transactions: data.transactions.map((t) => (t.id === linkedId ? transfer : t)),
    };
  }
  return create ? { ...data, transactions: [...data.transactions, transfer] } : data;
}

export function addTransaction(
  data: AppData,
  input: TransactionInput,
  id: string = newId(),
): AppData {
  const valid = validate(data, input);
  const added = { ...data, transactions: [...data.transactions, { id, ...valid }] };
  return syncCardTransfer(added, id, true);
}

export function updateTransaction(data: AppData, id: string, input: TransactionInput): AppData {
  const previous = data.transactions.find((t) => t.id === id);
  if (!previous) throw new ValidationError('Không tìm thấy giao dịch.');
  const valid = validate(data, input, previous);
  // Editing a recorded recurring payment keeps it linked, so it is not shown as due again.
  const keep = previous.recurringId
    ? { recurringId: previous.recurringId, recurringDate: previous.recurringDate }
    : {};
  const updated = {
    ...data,
    transactions: data.transactions.map((t) => (t.id === id ? { id, ...valid, ...keep } : t)),
  };
  // Only create a missing payment when the expense just moved onto the card, so a payment
  // the user deleted on purpose does not come back on every edit.
  return syncCardTransfer(updated, id, previous.sourceId !== valid.sourceId);
}

/** Deletes a transaction and, for a card expense, its automatic card payment. */
export function deleteTransaction(data: AppData, id: string): AppData {
  const linkedId = linkedTransferId(id);
  return {
    ...data,
    transactions: data.transactions.filter((t) => t.id !== id && t.id !== linkedId),
  };
}

/** The transaction plus any automatic payment that goes with it, with positions (for undo). */
export function withLinked(data: AppData, id: string): { transaction: Transaction; index: number }[] {
  const linkedId = linkedTransferId(id);
  return data.transactions
    .map((transaction, index) => ({ transaction, index }))
    .filter(({ transaction }) => transaction.id === id || transaction.id === linkedId);
}

/** Newest date first; within a day, most recently added first. */
export function sortNewestFirst(transactions: Transaction[]): Transaction[] {
  return transactions
    .map((t, index) => ({ t, index }))
    .sort((a, b) => (a.t.date === b.t.date ? b.index - a.index : a.t.date < b.t.date ? 1 : -1))
    .map(({ t }) => t);
}

export interface LastUsed {
  categoryId: string;
  sourceId: string;
  toSourceId: string;
}

/** Category and accounts of the last added transaction of this type, to prefill the form. */
export function lastUsed(data: AppData, type: TransactionType): LastUsed | null {
  const activeOrEmpty = (id: string | undefined) =>
    id && data.sources.some((s) => s.id === id && !s.archived) ? id : '';
  for (let i = data.transactions.length - 1; i >= 0; i--) {
    const t = data.transactions[i];
    if (t.type !== type) continue;
    return {
      categoryId: t.categoryId,
      sourceId: activeOrEmpty(t.sourceId),
      toSourceId: activeOrEmpty(t.toSourceId),
    };
  }
  return null;
}

export function groupByDate(transactions: Transaction[]): { date: string; items: Transaction[] }[] {
  const groups: { date: string; items: Transaction[] }[] = [];
  for (const t of transactions) {
    const last = groups.at(-1);
    if (last && last.date === t.date) last.items.push(t);
    else groups.push({ date: t.date, items: [t] });
  }
  return groups;
}

/** Puts a deleted transaction back at its old position (undo). No-op if it is already there. */
export function restoreTransaction(data: AppData, transaction: Transaction, index: number): AppData {
  if (data.transactions.some((t) => t.id === transaction.id)) return data;
  const transactions = [...data.transactions];
  transactions.splice(Math.min(index, transactions.length), 0, transaction);
  return { ...data, transactions };
}
