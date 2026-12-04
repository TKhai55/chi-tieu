import { defaultSubcategories } from './categories';
import type { AppData, Subcategory } from './types';

export const STORAGE_KEY = 'expense-app:data';

export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const CURRENT_VERSION = 2;

export function createDefaultData(): AppData {
  return {
    version: CURRENT_VERSION,
    transactions: [],
    sources: [
      { id: 'cash', name: 'Tiền mặt', kind: 'cash', openingBalance: 0 },
      { id: 'bank', name: 'Ngân hàng', kind: 'bank', openingBalance: 0 },
    ],
    subcategories: defaultSubcategories(),
    settings: {
      periodStartDay: 10,
      periodStartOverrides: {},
      paydayShift: 'before',
    },
    templates: [],
    recurring: [],
    events: [],
    goals: [],
    budget: {
      mode: 'period',
      total: 0,
      weeklyFlexible: 0,
      fixedEstimates: {},
      periodEstimates: {},
      dayWeighting: 'auto',
      weekendShare: 0.65,
      fixedDone: {},
      categoryLimits: {},
      groupOverrides: {},
      totalOverrides: {},
    },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * v1 -> v2: new default subcategory "Lãi vay/lãi thẻ" and "Streaming" renamed to
 * "Đăng ký dịch vụ". Only touches defaults; subcategories the user removed stay removed.
 */
function migrateV1Subcategories(subcategories: Subcategory[]): Subcategory[] {
  const migrated = subcategories.map((s) =>
    s.id === 'bills.streaming' && s.label === 'Streaming' ? { ...s, label: 'Đăng ký dịch vụ' } : s,
  );
  if (!migrated.some((s) => s.id === 'fees.interest')) {
    migrated.push({ id: 'fees.interest', parentId: 'fees', label: 'Lãi vay/lãi thẻ' });
  }
  return migrated;
}

function usedAutoPayments(transactions: unknown, cardId: string): boolean {
  return (
    Array.isArray(transactions) &&
    (transactions as AppData['transactions']).some((t) => t.linkedExpenseId && t.toSourceId === cardId)
  );
}

/** Fills in fields missing from older or partial saves and applies version migrations. */
export function normalizeData(raw: unknown): AppData {
  if (!isObject(raw)) throw new Error('Data is not an object');
  const defaults = createDefaultData();
  const settings = isObject(raw.settings) ? raw.settings : {};
  const version = typeof raw.version === 'number' ? raw.version : 1;
  let subcategories = Array.isArray(raw.subcategories)
    ? (raw.subcategories as Subcategory[])
    : defaults.subcategories;
  if (version < 2 && Array.isArray(raw.subcategories)) {
    subcategories = migrateV1Subcategories(subcategories);
  }
  return {
    version: CURRENT_VERSION,
    transactions: Array.isArray(raw.transactions)
      ? (raw.transactions as AppData['transactions'])
      : defaults.transactions,
    sources: Array.isArray(raw.sources)
      ? (raw.sources as AppData['sources']).map((s) => ({
          ...s,
          openingBalance: s.openingBalance ?? 0,
          // Cards saved when "auto" was the unstated default keep it if they already used it.
          ...(s.paymentSourceId && !s.cardPayMode && usedAutoPayments(raw.transactions, s.id)
            ? { cardPayMode: 'auto' as const }
            : {}),
        }))
      : defaults.sources,
    subcategories,
    settings: { ...defaults.settings, ...(settings as Partial<AppData['settings']>) },
    budget: {
      ...defaults.budget,
      ...(isObject(raw.budget) ? (raw.budget as Partial<AppData['budget']>) : {}),
    },
    templates: Array.isArray(raw.templates) ? (raw.templates as AppData['templates']) : [],
    recurring: Array.isArray(raw.recurring) ? (raw.recurring as AppData['recurring']) : [],
    events: Array.isArray(raw.events) ? (raw.events as AppData['events']) : [],
    goals: Array.isArray(raw.goals) ? (raw.goals as AppData['goals']) : [],
  };
}

export interface LoadResult {
  data: AppData;
  /** Set when stored data could not be read; the raw text was copied to this key. */
  corruptBackupKey?: string;
}

export function loadData(storage: KeyValueStorage, now: () => number = Date.now): LoadResult {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return { data: createDefaultData() };
  try {
    return { data: normalizeData(JSON.parse(raw)) };
  } catch {
    // Never silently drop the user's data: keep the unreadable text aside.
    const corruptBackupKey = `${STORAGE_KEY}:corrupt-${now()}`;
    storage.setItem(corruptBackupKey, raw);
    return { data: createDefaultData(), corruptBackupKey };
  }
}

export function saveData(storage: KeyValueStorage, data: AppData): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(data));
}
