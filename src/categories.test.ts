import { describe, expect, it } from 'vitest';
import {
  addSubcategory,
  categoryLabel,
  defaultSubcategories,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  parentCategoryId,
  removeSubcategory,
  renameSubcategory,
  restoreSubcategory,
  visibleSubcategories,
} from './categories';
import { ValidationError } from './errors';
import { createDefaultData } from './storage';
import { addTransaction, type TransactionInput } from './transactions';

const coffee: TransactionInput = {
  type: 'expense',
  amount: 45_000,
  date: '2026-11-27',
  categoryId: 'food.coffee',
  sourceId: 'cash',
  note: '',
};

describe('built-in categories', () => {
  it('have unique ids and every default subcategory has a real parent', () => {
    const topIds = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES].map((c) => c.id);
    const subIds = defaultSubcategories().map((s) => s.id);
    expect(new Set([...topIds, ...subIds]).size).toBe(topIds.length + subIds.length);
    for (const sub of defaultSubcategories()) expect(topIds).toContain(sub.parentId);
  });

  it('resolves labels and parents for both levels', () => {
    const data = createDefaultData();
    expect(categoryLabel(data, 'food.coffee')).toBe('Cà phê/trà sữa');
    expect(categoryLabel(data, 'food')).toBe('Ăn uống');
    expect(parentCategoryId(data, 'food.coffee')).toBe('food');
    expect(parentCategoryId(data, 'food')).toBe('food');
  });
});

describe('retired investment category', () => {
  it('is no longer offered but old transactions keep their label and stay valid', () => {
    expect(EXPENSE_CATEGORIES.some((c) => c.id === 'investment')).toBe(false);
    const data = createDefaultData();
    expect(categoryLabel(data, 'investment')).toBe('Đầu tư');
    expect(() => addTransaction(data, { ...coffee, categoryId: 'investment' })).not.toThrow();
  });
});

describe('editing subcategories', () => {
  it('adds, renames and lists visible ones', () => {
    let data = addSubcategory(createDefaultData(), 'food', ' Bún bò ', 'bunbo');
    data = renameSubcategory(data, 'bunbo', 'Bún bò Huế');
    expect(visibleSubcategories(data, 'food').map((s) => s.label)).toContain('Bún bò Huế');
  });

  it('rejects duplicates within the same parent only', () => {
    expect(() => addSubcategory(createDefaultData(), 'food', 'ăn ngoài')).toThrow(ValidationError);
    expect(() => addSubcategory(createDefaultData(), 'travel', 'Ăn ngoài')).not.toThrow();
  });

  it('deletes unused subcategories but hides used ones', () => {
    const unused = removeSubcategory(createDefaultData(), 'food.snacks');
    expect(unused.subcategories.some((s) => s.id === 'food.snacks')).toBe(false);

    const withTx = addTransaction(createDefaultData(), coffee);
    const hidden = removeSubcategory(withTx, 'food.coffee');
    expect(hidden.subcategories.find((s) => s.id === 'food.coffee')?.hidden).toBe(true);
    expect(visibleSubcategories(hidden, 'food').some((s) => s.id === 'food.coffee')).toBe(false);
    expect(visibleSubcategories(restoreSubcategory(hidden, 'food.coffee'), 'food')).toHaveLength(4);
  });
});

describe('transactions with subcategories', () => {
  it('accepts a subcategory of the right type', () => {
    expect(addTransaction(createDefaultData(), coffee).transactions).toHaveLength(1);
  });

  it('rejects an expense subcategory on income', () => {
    expect(() => addTransaction(createDefaultData(), { ...coffee, type: 'income' })).toThrow(
      ValidationError,
    );
  });

  it('rejects a hidden subcategory for new transactions', () => {
    const data = removeSubcategory(addTransaction(createDefaultData(), coffee), 'food.coffee');
    expect(() => addTransaction(data, coffee)).toThrow(ValidationError);
  });
});
