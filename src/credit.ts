import { accountBalances, cardPot, realBalance } from './balances';
import { todayISO } from './dates';
import { unbilledInstallments } from './installments';
import { cardPayMode, isCredit } from './sources';
import type { AppData, Source } from './types';

export interface CardUsage {
  /** What the bank says is owed (pending automatic payments not made yet still count). */
  used: number;
  /** Money sitting in the card when more was paid in than spent (0 otherwise). */
  surplus: number;
  limit: number | null;
  /** limit − used, when a limit is set. */
  available: number | null;
  /** Automatic payments into this card recorded but not made yet. */
  toTransfer: number;
  payer: Source | null;
}

export function cardUsage(data: AppData, card: Source): CardUsage {
  const real = realBalance(data, card.id);
  const used = Math.max(-real, 0);
  const toTransfer = data.transactions
    .filter((t) => t.pending && t.toSourceId === card.id)
    .reduce((sum, t) => sum + t.amount, 0);
  const limit = card.creditLimit ?? null;
  return {
    used,
    surplus: Math.max(real, 0),
    limit,
    available: limit === null ? null : limit - used,
    toTransfer,
    payer: data.sources.find((s) => s.id === card.paymentSourceId) ?? null,
  };
}

/** Cards that are paid from this account. */
export function cardsPaidFrom(data: AppData, accountId: string): Source[] {
  return data.sources.filter(
    (s) => !s.archived && isCredit(s.kind) && s.paymentSourceId === accountId,
  );
}

/** Money held in an account for cards in "reserve" mode: what those cards currently owe. */
export function heldForCards(data: AppData, accountId: string): number {
  const balances = accountBalances(data);
  return cardsPaidFrom(data, accountId)
    .filter((card) => cardPayMode(card) === 'reserve')
    .reduce((sum, card) => sum + Math.max(-balances[card.id], 0), 0);
}

/**
 * How much an account is short of what the cards it pays owe, both as the bank sees them
 * (automatic payments not made yet still sit in the account). 0 when it has enough.
 * A reserve that also pays cards is short of the card spending not moved in yet, even when
 * its own savings could cover it.
 */
export function paymentShortfall(data: AppData, accountId: string, today: string = todayISO()): number {
  const owed = billedOwed(data, accountId, today);
  const short = Math.max(owed - Math.max(realBalance(data, accountId), 0), 0);
  return Math.max(short, cardPot(data, accountId)?.unfunded ?? 0);
}

/** What the cards paid from an account owe, instalment parts not billed yet left out. */
function billedOwed(data: AppData, accountId: string, today: string): number {
  return cardsPaidFrom(data, accountId).reduce(
    (sum, card) => sum + Math.max(cardUsage(data, card).used - unbilledInstallments(data, card.id, today), 0),
    0,
  );
}

export interface TopUpNeed {
  /** The account the cards are paid from. */
  payer: Source;
  cards: Source[];
  /** What those cards owe in total. */
  owed: number;
  short: number;
  /** The payer is a reserve: the money is there, but card spending should be moved in. */
  reserve: boolean;
  /** Where money usually comes from to fill the payer (last top-up), if known. */
  from: Source | null;
}

/** Accounts that pay cards and hold less than those cards owe: money to move in. */
export function topUpNeeds(data: AppData): TopUpNeed[] {
  const needs: TopUpNeed[] = [];
  for (const payer of data.sources) {
    if (payer.archived || isCredit(payer.kind) || payer.kind === 'person') continue;
    const cards = cardsPaidFrom(data, payer.id);
    if (cards.length === 0) continue;
    const short = paymentShortfall(data, payer.id);
    if (short <= 0) continue;
    const owed = billedOwed(data, payer.id, todayISO());
    needs.push({ payer, cards, owed, short, reserve: cardPot(data, payer.id) !== null, from: lastTopUpSource(data, payer.id) });
  }
  return needs;
}

function lastTopUpSource(data: AppData, payerId: string): Source | null {
  for (let i = data.transactions.length - 1; i >= 0; i--) {
    const t = data.transactions[i];
    if (t.type !== 'transfer' || t.toSourceId !== payerId) continue;
    const from = data.sources.find((s) => s.id === t.sourceId);
    if (from && !from.archived && !isCredit(from.kind) && from.kind !== 'person') return from;
  }
  return null;
}

/**
 * Marks a card's pending automatic payments as actually made (only those dated up to
 * `upTo` when given, e.g. one statement). Balances in this app do not change.
 */
export function markCardTransfersDone(data: AppData, cardId: string, upTo?: string): AppData {
  return {
    ...data,
    transactions: data.transactions.map((t) =>
      t.pending && t.toSourceId === cardId && (!upTo || t.date <= upTo) ? { ...t, pending: false } : t,
    ),
  };
}
