import { addSource } from './sources';
import { isPristine } from './syncModel';
import type { AppData, SourceKind } from './types';

/** An account entered on the first-run screen, with what is in it today. */
export interface StartAccount {
  name: string;
  kind: SourceKind;
  /** Money in it now; for a credit card, what is owed on it. */
  amount: number;
}

export const START_KINDS: SourceKind[] = ['cash', 'bank', 'ewallet', 'savings', 'credit_card'];

/** A brand-new app (first open, or after "Xoá toàn bộ dữ liệu"): nothing recorded yet. */
export function needsOnboarding(data: AppData): boolean {
  return !data.settings.onboarded && isPristine(data);
}

/**
 * Sets the app up from the first-run answers: payday, today's balances (tracking starts today),
 * and the "money on hand" budget, which works from those balances without more setup.
 */
export function applyOnboarding(data: AppData, payday: number, accounts: StartAccount[], today: string): AppData {
  const listed = accounts.filter((a) => a.name.trim());
  let next: AppData = {
    ...data,
    settings: { ...data.settings, periodStartDay: payday, trackingStart: today, onboarded: true },
    budget: { ...data.budget, mode: 'balance' },
  };
  if (listed.length === 0) return next;
  // The first cash and bank rows keep the built-in ids; the rest are new accounts.
  next = { ...next, sources: [] };
  const used = new Set<string>();
  for (const a of listed) {
    const fixedId = (a.kind === 'cash' || a.kind === 'bank') && !used.has(a.kind) ? a.kind : undefined;
    if (fixedId) used.add(fixedId);
    next = addSource(
      next,
      { name: a.name.trim(), kind: a.kind, openingBalance: a.kind === 'credit_card' ? -a.amount : a.amount },
      fixedId,
    );
  }
  return next;
}

/** "Bỏ qua": start with the defaults from today. */
export function skipOnboarding(data: AppData, today: string): AppData {
  return { ...data, settings: { ...data.settings, trackingStart: today, onboarded: true } };
}
