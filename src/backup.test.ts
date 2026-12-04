import { describe, expect, it } from 'vitest';
import { backupFileName, createBackup, daysSinceBackup, parseBackup } from './backup';
import { ValidationError } from './errors';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';

const sample = addTransaction(
  createDefaultData(),
  { type: 'expense', amount: 45_000, date: '2026-11-28', categoryId: 'food.coffee', sourceId: 'cash', note: 'Cà phê' },
  't1',
);

describe('backup', () => {
  it('counts days since the last backup', () => {
    expect(daysSinceBackup(sample, '2026-11-28')).toBeNull();
    const backedUp = {
      ...sample,
      settings: { ...sample.settings, lastBackupAt: new Date(2026, 9, 29, 8).toISOString() },
    };
    expect(daysSinceBackup(backedUp, '2026-11-28')).toBe(30);
  });

  it('names the file by local date', () => {
    expect(backupFileName(new Date(2026, 10, 28, 23, 30))).toBe('chi-tieu-sao-luu-2026-11-28.json');
  });

  it('round-trips data and keeps the export time', () => {
    const text = createBackup(sample, new Date('2026-11-28T10:00:00Z'));
    expect(parseBackup(text)).toEqual({ data: sample, exportedAt: '2026-11-28T10:00:00.000Z' });
  });

  it('accepts a bare data object', () => {
    expect(parseBackup(JSON.stringify(sample)).data).toEqual(sample);
  });

  it.each([
    ['not JSON', 'hello'],
    ['another app', JSON.stringify({ foo: 1 })],
    ['an array', '[]'],
    [
      'a transaction on a missing account',
      JSON.stringify({
        ...sample,
        transactions: [{ ...sample.transactions[0], sourceId: 'gone' }],
      }),
    ],
  ])('rejects %s', (_, text) => {
    expect(() => parseBackup(text)).toThrow(ValidationError);
  });
});
