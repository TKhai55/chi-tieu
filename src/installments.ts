import { dayInMonth } from './statements';
import { addTransaction } from './transactions';
import type { AppData, Source, Transaction } from './types';

export const INSTALLMENT_MONTHS = [3, 6, 9, 12, 18, 24, 36];

/** The parts of an instalment purchase: equal, the rounding left over on the last one. */
export function installmentParts(amount: number, months: number): number[] {
  const part = Math.floor(amount / months);
  return Array.from({ length: months }, (_, i) => (i === months - 1 ? amount - part * (months - 1) : part));
}

/**
 * When each part is billed: on the card's statements from the first one closing on or after
 * the purchase (monthly from the purchase date for a card without a statement day).
 */
export function billingDates(t: Transaction, card: Source | undefined): string[] {
  const months = t.installment?.months ?? 1;
  const day = card?.statementDay;
  const first = day ? (dayInMonth(t.date, 0, day) >= t.date ? dayInMonth(t.date, 0, day) : dayInMonth(t.date, 1, day)) : t.date;
  return Array.from({ length: months }, (_, i) => (day ? dayInMonth(first, i, day) : dayInMonth(t.date, i, Number(t.date.slice(8)))));
}

/** Instalment purchases on a card. */
function purchases(data: AppData, cardId: string): Transaction[] {
  return data.transactions.filter((t) => t.type === 'expense' && t.sourceId === cardId && t.installment && t.installment.months > 1);
}

/**
 * Parts not billed yet on `date`: the card owes them, but they are not due and do not come
 * out of the money for this period.
 */
export function unbilledInstallments(data: AppData, cardId: string, date: string): number {
  const card = data.sources.find((s) => s.id === cardId);
  let sum = 0;
  for (const t of purchases(data, cardId)) {
    if (t.date > date) continue;
    const parts = installmentParts(t.amount, t.installment!.months);
    billingDates(t, card).forEach((billed, i) => {
      if (billed > date) sum += parts[i];
    });
  }
  return sum;
}

/** Remaining parts of each instalment purchase, for the card's line in Tài khoản. */
export function installmentProgress(data: AppData, card: Source, today: string): { t: Transaction; billed: number; left: number }[] {
  return purchases(data, card.id)
    .map((t) => {
      const dates = billingDates(t, card);
      const billed = dates.filter((d) => d <= today).length;
      const parts = installmentParts(t.amount, t.installment!.months);
      return { t, billed, left: parts.slice(billed).reduce((a, b) => a + b, 0) };
    })
    .filter((p) => p.left > 0);
}

/**
 * Records the monthly instalment fee for every part billed so far, once each (a fee the user
 * deletes is not added again: the purchase keeps the count).
 */
export function applyInstallmentFees(data: AppData, today: string): { data: AppData; charged: number } {
  let next = data;
  let charged = 0;
  const tracking = data.settings.trackingStart ?? '0000-00-00';
  for (const card of data.sources) {
    for (const t of purchases(data, card.id)) {
      const fee = t.installment!.feePerMonth ?? 0;
      if (fee <= 0) continue;
      const dates = billingDates(t, card).filter((d) => d <= today);
      const done = t.installment!.feesCharged ?? 0;
      if (dates.length <= done) continue;
      for (let i = done; i < dates.length; i++) {
        if (dates[i] < tracking) continue;
        next = addTransaction(next, {
          type: 'expense',
          amount: fee,
          date: dates[i],
          categoryId: 'fees',
          sourceId: card.id,
          note: `Phí trả góp ${i + 1}/${t.installment!.months}${t.note ? ` · ${t.note}` : ''} (tự ghi)`,
        });
        charged += 1;
      }
      next = {
        ...next,
        transactions: next.transactions.map((x) =>
          x.id === t.id ? { ...x, installment: { ...x.installment!, feesCharged: dates.length } } : x,
        ),
      };
    }
  }
  return { data: next, charged };
}
