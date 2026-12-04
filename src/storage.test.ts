import { describe, expect, it } from 'vitest';
import { createDefaultData, loadData, saveData, STORAGE_KEY, type KeyValueStorage } from './storage';

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & {
  items: Record<string, string>;
} {
  const items = { ...initial };
  return {
    items,
    getItem: (key) => items[key] ?? null,
    setItem: (key, value) => {
      items[key] = value;
    },
  };
}

describe('loadData', () => {
  it('returns default data with cash and bank sources when nothing is stored', () => {
    const { data, corruptBackupKey } = loadData(memoryStorage());
    expect(corruptBackupKey).toBeUndefined();
    expect(data.sources.map((s) => s.name)).toEqual(['Tiền mặt', 'Ngân hàng']);
    expect(data.settings.periodStartDay).toBe(10);
    expect(data.transactions).toEqual([]);
  });

  it('round-trips saved data', () => {
    const storage = memoryStorage();
    const data = createDefaultData();
    data.transactions.push({
      id: 't1',
      type: 'expense',
      amount: 50000,
      date: '2026-11-27',
      categoryId: 'food',
      sourceId: 'cash',
      note: 'Phở',
    });
    saveData(storage, data);
    expect(loadData(storage).data).toEqual(data);
  });

  it('fills missing fields from defaults', () => {
    const storage = memoryStorage({
      [STORAGE_KEY]: JSON.stringify({ transactions: [], settings: { periodStartDay: 5 } }),
    });
    const { data } = loadData(storage);
    expect(data.settings).toEqual({ periodStartDay: 5, periodStartOverrides: {}, paydayShift: 'before' });
    expect(data.sources).toHaveLength(2);
    expect(data.subcategories.length).toBeGreaterThan(40);
  });

  it('defaults opening balance on sources saved before it existed', () => {
    const storage = memoryStorage({
      [STORAGE_KEY]: JSON.stringify({ sources: [{ id: 'x', name: 'Ví', kind: 'cash' }] }),
    });
    expect(loadData(storage).data.sources).toEqual([
      { id: 'x', name: 'Ví', kind: 'cash', openingBalance: 0 },
    ]);
  });

  it('migrates v1 subcategories without resurrecting removed ones', () => {
    const storage = memoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        version: 1,
        subcategories: [
          { id: 'bills.streaming', parentId: 'bills', label: 'Streaming' },
          { id: 'bills.custom', parentId: 'bills', label: 'Truyền hình cáp' },
        ],
      }),
    });
    const { data } = loadData(storage);
    expect(data.version).toBe(2);
    expect(data.subcategories).toEqual([
      { id: 'bills.streaming', parentId: 'bills', label: 'Đăng ký dịch vụ' },
      { id: 'bills.custom', parentId: 'bills', label: 'Truyền hình cáp' },
      { id: 'fees.interest', parentId: 'fees', label: 'Lãi vay/lãi thẻ' },
    ]);
  });

  it('keeps a renamed streaming subcategory as the user named it', () => {
    const storage = memoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        version: 1,
        subcategories: [{ id: 'bills.streaming', parentId: 'bills', label: 'Netflix' }],
      }),
    });
    expect(loadData(storage).data.subcategories[0].label).toBe('Netflix');
  });

  it('does not migrate v2 data again', () => {
    const storage = memoryStorage({
      [STORAGE_KEY]: JSON.stringify({ version: 2, subcategories: [] }),
    });
    expect(loadData(storage).data.subcategories).toEqual([]);
  });

  it('keeps unreadable data aside instead of dropping it', () => {
    const storage = memoryStorage({ [STORAGE_KEY]: '{not json' });
    const { data, corruptBackupKey } = loadData(storage, () => 123);
    expect(corruptBackupKey).toBe(`${STORAGE_KEY}:corrupt-123`);
    expect(storage.items[`${STORAGE_KEY}:corrupt-123`]).toBe('{not json');
    expect(data).toEqual(createDefaultData());
  });
});
