import { describe, expect, it } from 'vitest';
import { addEvent } from './events';
import { transactionsCsv, topExpenses } from './report';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';
import type { AppData } from './types';

function setup(): AppData {
  let data = addEvent(createDefaultData(), { name: 'Đà Lạt', startDate: '2026-12-01' }, 'dl');
  data = addTransaction(data, { type: 'expense', amount: 45_000, date: '2026-12-02', categoryId: 'food', sourceId: 'cash', note: 'Phở, "đặc biệt"', eventId: 'dl' });
  data = addTransaction(data, { type: 'income', amount: 20_000_000, date: '2026-12-01', categoryId: 'salary', sourceId: 'bank', note: '' });
  data = addTransaction(data, { type: 'transfer', amount: 500_000, date: '2026-12-02', categoryId: '', sourceId: 'bank', toSourceId: 'cash', note: '=1+1' });
  return data;
}

describe('transactionsCsv', () => {
  it('writes a BOM, a header and one escaped row per transaction, oldest first', () => {
    const data = setup();
    const lines = transactionsCsv(data, data.transactions).split('\r\n');
    expect(lines[0]).toBe('﻿Ngày,Loại,Danh mục,Danh mục con,Số tiền,Tài khoản,Đến tài khoản,Ghi chú,Sự kiện,Ngoại tệ,Số tiền ngoại tệ,Tỉ giá');
    expect(lines[1]).toMatch(/^01\/12\/2026,Thu,/);
    expect(lines[2]).toBe('02/12/2026,Chi,Ăn uống,,45000,Tiền mặt,,"Phở, ""đặc biệt""",Đà Lạt,,,');
    expect(lines[3]).toMatch(/^02\/12\/2026,Chuyển tiền,,,500000,.*,Tiền mặt,'=1\+1,,,,$/);
    expect(lines).toHaveLength(5);
  });
});

describe('topExpenses', () => {
  it('keeps only expenses, biggest first', () => {
    const data = setup();
    expect(topExpenses(data.transactions, 5).map((t) => t.amount)).toEqual([45_000]);
  });
});

describe('transactionsCsv with a foreign amount', () => {
  it('adds the currency, the amount in it and the rate', () => {
    const data = setup();
    const t = { ...data.transactions[1], amount: 2_540_000, foreign: { currency: 'JPY', amount: 15_000, rate: 169.33 } };
    const line = transactionsCsv(data, [t]).split('\r\n')[1];
    expect(line.endsWith(',JPY,15000,169.33')).toBe(true);
  });
});
