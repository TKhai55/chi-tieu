import { categoryLabel } from './categories';
import { ValidationError } from './errors';
import { formatCompactVND } from './format';
import { newId } from './id';
import { addTransaction, type TransactionInput } from './transactions';
import type { AppData, QuickTemplate, Transaction } from './types';

export type TemplateInput = Omit<QuickTemplate, 'id' | 'label'> & { label?: string };

/** "Cà phê/trà sữa 45k" — the default name of a template. */
export function defaultTemplateLabel(data: AppData, t: Omit<TemplateInput, 'label'>): string {
  const name = t.type === 'transfer' ? 'Chuyển tiền' : categoryLabel(data, t.categoryId);
  return t.amount > 0 ? `${name} ${formatCompactVND(t.amount)}` : name;
}

/** Validated as a transaction would be (amount 0 = ask), so a template can always be used. */
function validate(data: AppData, input: TemplateInput): QuickTemplate {
  const probe = { ...input, amount: input.amount > 0 ? input.amount : 1, date: '2000-01-01' };
  // Throws the same messages as a transaction (missing category, archived account…).
  addTransaction(data, probe as TransactionInput, 'probe');
  const { label, ...rest } = input;
  const clean: Omit<QuickTemplate, 'id'> = {
    ...rest,
    amount: Math.max(input.amount, 0),
    note: input.note.trim(),
    label: label?.trim() || defaultTemplateLabel(data, rest),
  };
  if (clean.type !== 'transfer') delete clean.toSourceId;
  return { id: '', ...clean };
}

export function addTemplate(data: AppData, input: TemplateInput, id: string = newId()): AppData {
  const valid = validate(data, input);
  return { ...data, templates: [...data.templates, { ...valid, id }] };
}

export function updateTemplate(data: AppData, id: string, patch: { label: string; amount: number }): AppData {
  const current = data.templates.find((t) => t.id === id);
  if (!current) throw new ValidationError('Không tìm thấy mẫu.');
  if (!Number.isInteger(patch.amount) || patch.amount < 0) throw new ValidationError('Số tiền không hợp lệ.');
  const valid = validate(data, { ...current, ...patch });
  return { ...data, templates: data.templates.map((t) => (t.id === id ? { ...valid, id } : t)) };
}

export function removeTemplate(data: AppData, id: string): AppData {
  return { ...data, templates: data.templates.filter((t) => t.id !== id) };
}

/** The transaction a template stands for, dated `date`. Amount 0 stays 0 (to be asked). */
export function templateToInput(t: QuickTemplate, date: string): TransactionInput {
  return {
    type: t.type,
    amount: t.amount,
    date,
    categoryId: t.categoryId,
    sourceId: t.sourceId,
    ...(t.type === 'transfer' ? { toSourceId: t.toSourceId } : {}),
    note: t.note,
  };
}

/** A transaction copied as a new one for `date` (duplicate). */
export function copyAsInput(t: Transaction, date: string): TransactionInput {
  return {
    type: t.type,
    amount: t.amount,
    date,
    categoryId: t.categoryId,
    sourceId: t.sourceId,
    ...(t.type === 'transfer' ? { toSourceId: t.toSourceId } : {}),
    note: t.note,
  };
}

const SUGGEST_LOOKBACK = 120;
const MIN_REPEATS = 3;

/**
 * Expenses entered often (same category, account and amount at least 3 times among the
 * last ones), most frequent first, that are not templates yet. Offered as one-tap ideas.
 */
export function suggestTemplates(data: AppData, limit = 4): TemplateInput[] {
  const counts = new Map<string, { input: TemplateInput; count: number; last: number }>();
  const recent = data.transactions.slice(-SUGGEST_LOOKBACK);
  recent.forEach((t, index) => {
    if (t.type !== 'expense' || t.linkedExpenseId) return;
    const key = `${t.categoryId}|${t.sourceId}|${t.amount}`;
    const entry = counts.get(key) ?? {
      input: { type: 'expense', amount: t.amount, categoryId: t.categoryId, sourceId: t.sourceId, note: '' },
      count: 0,
      last: 0,
    };
    entry.count += 1;
    entry.last = index;
    counts.set(key, entry);
  });
  const existing = new Set(data.templates.map((t) => `${t.categoryId}|${t.sourceId}|${t.amount}`));
  const active = new Set(data.sources.filter((s) => !s.archived).map((s) => s.id));
  return [...counts.entries()]
    .filter(([key, e]) => e.count >= MIN_REPEATS && !existing.has(key) && active.has(e.input.sourceId))
    .sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last)
    .slice(0, limit)
    .map(([, e]) => ({ ...e.input, label: defaultTemplateLabel(data, e.input) }));
}
