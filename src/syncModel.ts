/**
 * Pure helpers for cloud sync. The cloud keeps one "meta" document (everything except
 * transactions, one field per top-level key) and one document per transaction, with an
 * `order` number that keeps the device's list order.
 */
import { normalizeData } from './storage';
import type { AppData, Transaction } from './types';

export const META_KEYS = [
  'version',
  'sources',
  'subcategories',
  'settings',
  'budget',
  'templates',
  'recurring',
  'events',
  'goals',
] as const;

export type MetaKey = (typeof META_KEYS)[number];
export type MetaFields = Partial<Record<MetaKey, unknown>>;
export type CloudTransaction = Transaction & { order: number };

export interface DataDiff {
  /** Top-level fields to replace as a whole. */
  meta: MetaFields;
  upserts: CloudTransaction[];
  removes: string[];
}

/** JSON with sorted keys and no undefined values, for comparing data from different sources. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : stableStringify(v))).join(',')}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`);
  return `{${entries.join(',')}}`;
}

const sameValue = (x: unknown, y: unknown) => x === y || stableStringify(x) === stableStringify(y);

/**
 * Same content. Data is changed by copying, so untouched parts keep their identity: comparing
 * those by reference first avoids serialising thousands of transactions on every change.
 */
export function sameData(a: AppData, b: AppData): boolean {
  if (a === b) return true;
  if (!META_KEYS.every((key) => sameValue(a[key], b[key]))) return false;
  if (a.transactions === b.transactions) return true;
  if (a.transactions.length !== b.transactions.length) return false;
  return a.transactions.every((t, i) => sameValue(t, b.transactions[i]));
}

export function isEmptyDiff(diff: DataDiff): boolean {
  return Object.keys(diff.meta).length === 0 && diff.upserts.length === 0 && diff.removes.length === 0;
}

/** Firestore rejects undefined values: drop them (a missing field reads back as undefined anyway). */
export function withoutUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Orders for transactions in `list`: known ones keep theirs, new ones go between their
 * neighbours (or after the last), so the cloud sorts them the way the device lists them.
 */
export function assignOrders(list: Transaction[], known: Map<string, number>): Map<string, number> {
  const orders = new Map<string, number>();
  let previous = -Infinity;
  for (let i = 0; i < list.length; i++) {
    const id = list[i].id;
    const own = known.get(id);
    if (own !== undefined && own > previous) {
      orders.set(id, own);
      previous = own;
      continue;
    }
    // Next known order after this position, to fit in between.
    let next: number | undefined;
    for (let j = i + 1; j < list.length; j++) {
      const o = known.get(list[j].id);
      if (o !== undefined && o > previous) {
        next = o;
        break;
      }
    }
    const order =
      previous === -Infinity
        ? next !== undefined
          ? next - 1
          : 0
        : next !== undefined
          ? (previous + next) / 2
          : previous + 1;
    orders.set(id, order);
    previous = order;
  }
  return orders;
}

/** What to write to turn `base` (what the cloud has) into `next`. */
export function diffData(base: AppData, next: AppData, known: Map<string, number>): { diff: DataDiff; orders: Map<string, number> } {
  const meta: MetaFields = {};
  for (const key of META_KEYS) {
    if (!sameValue(base[key], next[key])) meta[key] = next[key];
  }
  const orders = assignOrders(next.transactions, known);
  const before = new Map(base.transactions.map((t) => [t.id, t]));
  const upserts: CloudTransaction[] = [];
  for (const t of next.transactions) {
    const old = before.get(t.id);
    const order = orders.get(t.id)!;
    if (!old || known.get(t.id) !== order || !sameValue(old, t)) upserts.push({ ...t, order });
  }
  const ids = new Set(next.transactions.map((t) => t.id));
  const removes = base.transactions.filter((t) => !ids.has(t.id)).map((t) => t.id);
  return { diff: { meta, upserts, removes }, orders };
}

/** Everything, for a first upload or replacing the cloud copy. */
export function fullDiff(data: AppData, cloudIds: string[] = []): { diff: DataDiff; orders: Map<string, number> } {
  const orders = assignOrders(data.transactions, new Map());
  const ids = new Set(data.transactions.map((t) => t.id));
  const meta: MetaFields = {};
  for (const key of META_KEYS) meta[key] = data[key];
  return {
    diff: {
      meta,
      upserts: data.transactions.map((t) => ({ ...t, order: orders.get(t.id)! })),
      removes: cloudIds.filter((id) => !ids.has(id)),
    },
    orders,
  };
}

/** Rebuilds app data from the cloud documents. */
export function fromCloud(meta: MetaFields, transactions: CloudTransaction[]): { data: AppData; orders: Map<string, number> } {
  const sorted = [...transactions].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  const orders = new Map(sorted.map((t) => [t.id, t.order]));
  const list = sorted.map(({ order: _order, ...t }) => t as Transaction);
  return { data: normalizeData({ ...meta, transactions: list }), orders };
}

/** Applies changes made on this device (before sync started) on top of the cloud copy. */
export function applyDiff(data: AppData, diff: DataDiff): AppData {
  const removed = new Set(diff.removes);
  const changed = new Map(diff.upserts.map(({ order: _order, ...t }) => [t.id, t as Transaction]));
  const transactions = data.transactions
    .filter((t) => !removed.has(t.id))
    .map((t) => changed.get(t.id) ?? t);
  const present = new Set(transactions.map((t) => t.id));
  for (const t of changed.values()) if (!present.has(t.id)) transactions.push(t);
  return { ...data, ...(diff.meta as Partial<AppData>), transactions };
}

/** Nothing entered yet: only the starter accounts with no money and no records. */
export function isPristine(data: AppData): boolean {
  return (
    data.transactions.length === 0 &&
    data.templates.length === 0 &&
    data.recurring.length === 0 &&
    data.events.length === 0 &&
    data.goals.length === 0 &&
    data.sources.every((s) => (s.id === 'cash' || s.id === 'bank') && s.openingBalance === 0)
  );
}
