import { amountFromExpression } from './amount';
import { categoriesFor, categoryLabel } from './categories';
import { parseISODate } from './dates';
import { normalizeText } from './filters';
import { templateToInput } from './templates';
import { lastUsed, type TransactionInput } from './transactions';
import type { AppData, TransactionType } from './types';

export interface UrlEntry {
  input: TransactionInput;
  /** save=1: record straight away instead of opening the form. */
  save: boolean;
}

const TYPES: Record<string, TransactionType> = {
  expense: 'expense',
  chi: 'expense',
  income: 'income',
  thu: 'income',
  transfer: 'transfer',
  chuyen: 'transfer',
};

/** Category by id or by (accent-insensitive) name, subcategories included. */
function findCategoryId(data: AppData, type: TransactionType, value: string): string {
  const wanted = normalizeText(value);
  const parents = categoriesFor(type).map((c) => c.id);
  const candidates = [
    ...parents,
    ...data.subcategories.filter((s) => !s.hidden && parents.includes(s.parentId)).map((s) => s.id),
  ];
  return (
    candidates.find((id) => id === value) ??
    candidates.find((id) => normalizeText(categoryLabel(data, id)) === wanted) ??
    candidates.find((id) => normalizeText(categoryLabel(data, id)).startsWith(wanted)) ??
    ''
  );
}

/** Account by id or by (accent-insensitive) name. */
function findSourceId(data: AppData, value: string | null): string {
  if (!value) return '';
  const wanted = normalizeText(value);
  const active = data.sources.filter((s) => !s.archived);
  return (
    active.find((s) => s.id === value)?.id ??
    active.find((s) => normalizeText(s.name) === wanted)?.id ??
    active.find((s) => normalizeText(s.name).startsWith(wanted))?.id ??
    ''
  );
}

/**
 * Reads a quick-entry link such as
 *   ?add=expense&amount=45000&cat=Cà phê&src=MoMo&note=Highlands
 *   ?template=<id or name>&save=1
 * Returns null when the link carries no entry. Unknown names are left empty for the
 * form to ask; nothing is saved unless the result is complete and save=1.
 */
export function parseEntryUrl(search: string, data: AppData, today: string): UrlEntry | null {
  const params = new URLSearchParams(search);
  const save = params.get('save') === '1';
  const date = parseISODate(params.get('date') ?? '') ? params.get('date')! : today;

  const templateKey = params.get('template');
  if (templateKey) {
    const wanted = normalizeText(templateKey);
    const template =
      data.templates.find((t) => t.id === templateKey) ??
      data.templates.find((t) => normalizeText(t.label) === wanted);
    return template ? { input: templateToInput(template, date), save } : null;
  }

  const typeParam = params.get('add');
  if (typeParam === null) return null;
  const type = TYPES[normalizeText(typeParam)] ?? 'expense';
  const amountText = (params.get('amount') ?? '').replace(/[^\d+\-*/x×÷−]/g, '');
  const amount = amountText ? (amountFromExpression(amountText) ?? 0) : 0;
  const category = params.get('cat');
  // Not given in the link: start from what was used last time, like the + button does.
  const last = lastUsed(data, type);
  return {
    input: {
      type,
      amount,
      date,
      categoryId:
        type === 'transfer' ? '' : category ? findCategoryId(data, type, category) : (last?.categoryId ?? ''),
      sourceId: params.get('src') ? findSourceId(data, params.get('src')) : (last?.sourceId ?? ''),
      ...(type === 'transfer'
        ? { toSourceId: params.get('to') ? findSourceId(data, params.get('to')) : (last?.toSourceId ?? '') }
        : {}),
      note: params.get('note') ?? '',
    },
    save,
  };
}
