import { describe, expect, it } from 'vitest';
import { parseEntryUrl } from './entryUrl';
import { ValidationError } from './errors';
import { addSource } from './sources';
import { createDefaultData } from './storage';
import {
  addTemplate,
  copyAsInput,
  removeTemplate,
  suggestTemplates,
  templateToInput,
  updateTemplate,
} from './templates';
import { addTransaction } from './transactions';
import type { AppData } from './types';

function withMomo(): AppData {
  return addSource(createDefaultData(), { name: 'MoMo', kind: 'ewallet', openingBalance: 0 }, 'momo');
}

const coffee = { type: 'expense' as const, amount: 45_000, categoryId: 'food.coffee', sourceId: 'momo', note: ' Highlands ' };

describe('templates', () => {
  it('adds with a default label and trimmed note', () => {
    const data = addTemplate(withMomo(), coffee, 'q1');
    expect(data.templates).toEqual([
      { id: 'q1', label: 'Cà phê/trà sữa 45k', ...coffee, note: 'Highlands' },
    ]);
  });

  it('keeps a custom label and allows "ask the amount"', () => {
    const data = addTemplate(withMomo(), { ...coffee, amount: 0, label: 'Cafe sáng' }, 'q1');
    expect(data.templates[0]).toMatchObject({ label: 'Cafe sáng', amount: 0 });
  });

  it('rejects what could not become a transaction', () => {
    expect(() => addTemplate(withMomo(), { ...coffee, categoryId: 'salary' })).toThrow(ValidationError);
    expect(() => addTemplate(withMomo(), { ...coffee, sourceId: 'nope' })).toThrow(ValidationError);
  });

  it('updates label and amount, and removes', () => {
    let data = addTemplate(withMomo(), coffee, 'q1');
    data = updateTemplate(data, 'q1', { label: 'Cà phê', amount: 50_000 });
    expect(data.templates[0]).toMatchObject({ label: 'Cà phê', amount: 50_000 });
    expect(removeTemplate(data, 'q1').templates).toEqual([]);
  });

  it('turns a template or a transaction into a new entry for a date', () => {
    const data = addTemplate(withMomo(), coffee, 'q1');
    expect(templateToInput(data.templates[0], '2026-12-02')).toEqual({
      type: 'expense',
      amount: 45_000,
      date: '2026-12-02',
      categoryId: 'food.coffee',
      sourceId: 'momo',
      note: 'Highlands',
    });
    const withTx = addTransaction(withMomo(), { ...coffee, date: '2026-11-01' }, 't1');
    expect(copyAsInput(withTx.transactions[0], '2026-12-02')).toMatchObject({ date: '2026-12-02', amount: 45_000 });
  });
});

describe('suggestTemplates', () => {
  it('suggests repeated expenses that are not templates yet', () => {
    let data = withMomo();
    for (let i = 0; i < 3; i++) data = addTransaction(data, { ...coffee, date: `2026-11-0${i + 1}` });
    data = addTransaction(data, { ...coffee, amount: 99_000, date: '2026-11-05' }); // once only
    expect(suggestTemplates(data)).toEqual([
      { type: 'expense', amount: 45_000, categoryId: 'food.coffee', sourceId: 'momo', note: '', label: 'Cà phê/trà sữa 45k' },
    ]);
    expect(suggestTemplates(addTemplate(data, coffee))).toEqual([]);
  });
});

describe('parseEntryUrl', () => {
  it('reads an entry by names, accent-insensitive', () => {
    expect(parseEntryUrl('?add=chi&amount=45000&cat=ca%20phe&src=momo&note=Highlands', withMomo(), '2026-12-02')).toEqual({
      input: {
        type: 'expense',
        amount: 45_000,
        date: '2026-12-02',
        categoryId: 'food.coffee',
        sourceId: 'momo',
        note: 'Highlands',
      },
      save: false,
    });
  });

  it('leaves unknown names empty for the form to ask', () => {
    const entry = parseEntryUrl('?add=expense&cat=xyz&src=abc', withMomo(), '2026-12-02')!;
    expect(entry.input).toMatchObject({ categoryId: '', sourceId: '', amount: 0 });
  });

  it('falls back to the last used category and account', () => {
    const data = addTransaction(withMomo(), { ...coffee, date: '2026-12-01' });
    expect(parseEntryUrl('?add=expense', data, '2026-12-02')!.input).toMatchObject({
      categoryId: 'food.coffee',
      sourceId: 'momo',
      amount: 0,
    });
  });

  it('uses a template by id or name, with save', () => {
    const data = addTemplate(withMomo(), { ...coffee, label: 'Cafe sáng' }, 'q1');
    expect(parseEntryUrl('?template=cafe%20sang&save=1', data, '2026-12-02')).toMatchObject({
      input: { amount: 45_000, categoryId: 'food.coffee' },
      save: true,
    });
    expect(parseEntryUrl('?template=nope', data, '2026-12-02')).toBeNull();
  });

  it('ignores links without an entry', () => {
    expect(parseEntryUrl('', withMomo(), '2026-12-02')).toBeNull();
    expect(parseEntryUrl('?utm=x', withMomo(), '2026-12-02')).toBeNull();
  });
});
