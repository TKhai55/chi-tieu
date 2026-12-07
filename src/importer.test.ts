import { describe, expect, it } from 'vitest';
import { accountBalances } from './balances';
import { applyImport, guessDateOrder, guessMapping, looksLikeHeader, parseDateCell, planImport, type ImportOptions } from './importer';
import { transactionsCsv } from './report';
import { parseDelimited } from './sheet';
import { createDefaultData } from './storage';
import type { AppData } from './types';

function setup(): AppData {
  const data = createDefaultData();
  return {
    ...data,
    sources: [
      { id: 'cash', name: 'Tiền mặt', kind: 'cash', openingBalance: 500_000 },
      { id: 'vcb', name: 'Vietcombank', kind: 'bank', openingBalance: 10_000_000 },
    ],
    events: [{ id: 'dl', name: 'Đà Lạt', startDate: '2026-11-01' }],
  };
}

function plan(data: AppData, text: string, extra: Partial<ImportOptions> = {}) {
  const rows = parseDelimited(text);
  const mapping = guessMapping(rows[0]);
  return planImport(data, rows, {
    mapping,
    hasHeader: looksLikeHeader(mapping),
    dateOrder: guessDateOrder(rows.map((r) => r[mapping.date ?? 0])),
    defaultSourceId: 'cash',
    ...extra,
  });
}

describe('parseDelimited', () => {
  it('reads quoted cells, CRLF and a BOM', () => {
    expect(parseDelimited('﻿a,b\r\n"x, ""y""",2\r\n')).toEqual([['a', 'b'], ['x, "y"', '2']]);
  });
  it('guesses semicolons and tabs (Excel in Vietnamese, pasted cells)', () => {
    expect(parseDelimited('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseDelimited('Ngày\tSố tiền\n01/12/2026\t45.000\n')).toEqual([['Ngày', 'Số tiền'], ['01/12/2026', '45.000']]);
  });
});

describe('dates', () => {
  it('reads day-first, ISO, two-digit years, times and Excel day numbers', () => {
    expect(parseDateCell('05/12/2026')).toBe('2026-12-05');
    expect(parseDateCell('5-12-26 14:30')).toBe('2026-12-05');
    expect(parseDateCell('2026-12-05T10:00')).toBe('2026-12-05');
    expect(parseDateCell(46361)).toBe('2026-12-05');
    expect(parseDateCell('31/02/2026')).toBeNull();
    expect(parseDateCell('hôm qua')).toBeNull();
  });
  it('switches to month-first only when a date needs it', () => {
    expect(guessDateOrder(['12/25/2026', '01/02/2026'])).toBe('mdy');
    expect(guessDateOrder(['01/02/2026'])).toBe('dmy');
    expect(parseDateCell('12/25/2026', 'mdy')).toBe('2026-12-25');
  });
});

describe('guessMapping', () => {
  it('finds columns by their Vietnamese or English names', () => {
    expect(guessMapping(['Ngày giao dịch', 'Mô tả', 'Số tiền', 'Danh mục', 'Danh mục con', 'Tài khoản'])).toEqual({
      date: 0, note: 1, amount: 2, category: 3, subcategory: 4, source: 5,
    });
    expect(guessMapping(['Date', 'Description', 'Debit', 'Credit'])).toEqual({ date: 0, note: 1, expense: 2, income: 3 });
  });
});

describe('planImport', () => {
  it('reads a simple spending sheet: amounts are spending, categories matched, unknown ones kept', () => {
    const p = plan(
      setup(),
      'Ngày,Số tiền,Danh mục,Ghi chú\n01/12/2026,45.000,Ăn uống,Phở\n02/12/2026,30k,Cà phê,\n03/12/2026,"25,000",Cây cảnh,\n' +
        '04/12/2026,"1,5tr",Food,\n05/12/2026,,Ăn uống,\n',
    );
    expect(p.skipped).toEqual([{ row: 6, reason: 'Không có số tiền' }]);
    expect(p.inputs.map((t) => [t.type, t.amount, t.categoryId])).toEqual([
      ['expense', 45_000, 'food'],
      ['expense', 30_000, 'food.coffee'],
      ['expense', 25_000, p.newSubcategories[0].id],
      ['expense', 1_500_000, 'food'],
    ]);
    expect(p.newSubcategories.map((s) => [s.parentId, s.label])).toEqual([['other', 'Cây cảnh']]);
  });

  it('uses signs, type words and split columns for income vs spending', () => {
    expect(plan(setup(), 'Ngày,Số tiền\n01/12/2026,-50000\n02/12/2026,10000000\n').inputs.map((t) => t.type)).toEqual(['expense', 'income']);
    expect(plan(setup(), 'Ngày,Loại,Số tiền,Danh mục\n01/12/2026,Thu,15000000,Lương\n').inputs[0]).toMatchObject({ type: 'income', categoryId: 'salary' });
    const split = plan(setup(), 'Date,Description,Debit,Credit\n2026-12-01,Grab,60000,\n2026-12-02,Salary,,20000000\n');
    expect(split.inputs.map((t) => [t.type, t.amount, t.categoryId])).toEqual([
      ['expense', 60_000, 'other'],
      ['income', 20_000_000, 'other_income'],
    ]);
  });

  it('matches accounts by name and lists unknown ones, which go to the default account', () => {
    const p = plan(setup(), 'Ngày,Số tiền,Tài khoản\n01/12/2026,45000,vietcombank\n01/12/2026,45000,ACB\n');
    expect(p.inputs.map((t) => t.sourceId)).toEqual(['vcb', 'cash']);
    expect(p.unknownSources).toEqual(['ACB']);
  });

  it('skips rows already in the app and caps new rows per import', () => {
    const data = applyImport(setup(), plan(setup(), 'Ngày,Số tiền,Ghi chú\n01/12/2026,45000,Phở\n'), false);
    const again = plan(data, 'Ngày,Số tiền,Ghi chú\n01/12/2026,45000,Phở\n02/12/2026,45000,Phở\n');
    expect(again.duplicates).toBe(1);
    expect(again.inputs).toHaveLength(1);
  });

  it('round-trips the app’s own CSV export', () => {
    let data = setup();
    data = applyImport(
      data,
      plan(data, 'Ngày,Loại,Danh mục,Danh mục con,Số tiền,Tài khoản,Đến tài khoản,Ghi chú,Sự kiện,Ngoại tệ,Số tiền ngoại tệ,Tỉ giá\n' +
        '01/12/2026,Chi,Ăn uống,Cà phê/trà sữa,45000,Tiền mặt,,"Highlands, sáng",Đà Lạt,,,\n' +
        '02/12/2026,Chuyển tiền,,,500000,Vietcombank,Tiền mặt,,,,,\n' +
        '03/12/2026,Chi,Du lịch,,2540000,Vietcombank,,,,JPY,15000,169.33\n'),
      false,
    );
    expect(data.transactions.map((t) => [t.type, t.amount, t.categoryId, t.sourceId, t.toSourceId, t.eventId, t.foreign?.currency])).toEqual([
      ['expense', 45_000, 'food.coffee', 'cash', undefined, 'dl', undefined],
      ['transfer', 500_000, '', 'vcb', 'cash', undefined, undefined],
      ['expense', 2_539_950, 'travel', 'vcb', undefined, undefined, 'JPY'],
    ]);
    // Exported and imported again: everything is already there.
    const again = plan(data, transactionsCsv(data, data.transactions));
    expect(again.duplicates).toBe(3);
    expect(again.inputs).toHaveLength(0);
    expect(again.skipped).toEqual([]);
  });
});

describe('applyImport', () => {
  it('keeps today’s balances when asked, by moving the starting balances', () => {
    const data = setup();
    const p = plan(data, 'Ngày,Số tiền,Tài khoản\n01/01/2025,-45000,Tiền mặt\n02/01/2025,1000000,Vietcombank\n');
    const kept = applyImport(data, p, true);
    expect(accountBalances(kept)).toMatchObject({ cash: 500_000, vcb: 10_000_000 });
    expect(kept.transactions).toHaveLength(2);
    expect(accountBalances(applyImport(data, p, false))).toMatchObject({ cash: 455_000, vcb: 11_000_000 });
  });

  it('adds the new subcategories with the rows that use them', () => {
    const data = setup();
    const next = applyImport(data, plan(data, 'Ngày,Số tiền,Danh mục\n01/12/2026,30000,Cây cảnh\n'), true);
    const sub = next.subcategories.find((s) => s.label === 'Cây cảnh');
    expect(sub?.parentId).toBe('other');
    expect(next.transactions[0].categoryId).toBe(sub?.id);
  });
});
