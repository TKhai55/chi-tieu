import { describe, expect, it } from 'vitest';
import { parseQuickText } from './quickText';
import { addSource } from './sources';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';
import type { AppData } from './types';

const TODAY = '2026-12-07';
function setup(): AppData {
  let data = createDefaultData();
  data = addSource(data, { name: 'MoMo', kind: 'ewallet', openingBalance: 0 }, 'momo');
  data = addSource(data, { name: 'VCB', kind: 'bank', openingBalance: 0 }, 'vcb');
  return data;
}
const parse = (text: string, data = setup()) => parseQuickText(data, text, TODAY);

describe('parseQuickText', () => {
  it('reads amount, category and account from a short line', () => {
    expect(parse('cà phê 45k momo')).toEqual({
      type: 'expense', amount: 45_000, date: TODAY, categoryId: 'food.coffee', sourceId: 'momo', note: 'cà phê',
    });
    expect(parse('Lương 25tr VCB')).toMatchObject({ type: 'income', amount: 25_000_000, categoryId: 'salary', sourceId: 'vcb', note: 'Lương' });
    expect(parse('grab 1tr2 tiền mặt')).toMatchObject({ amount: 1_200_000, categoryId: 'transport.ride_hailing', sourceId: 'cash', note: 'grab' });
  });

  it('knows short bank names', () => {
    const data = addSource(setup(), { name: 'Techcombank – Lương', kind: 'bank', openingBalance: 0 }, 'tcb');
    expect(parse('lương 25tr tcb', data)?.sourceId).toBe('tcb');
    expect(parse('điện 500k vietcombank')?.sourceId).toBe('vcb');
  });

  it('understands the ways amounts are written', () => {
    expect(parse('ăn trưa 50')?.amount).toBe(50_000);
    expect(parse('đi chợ 230.000')?.amount).toBe(230_000);
    expect(parse('xăng 1,5tr')?.amount).toBe(1_500_000);
    expect(parse('tiền nhà 2 triệu')?.amount).toBe(2_000_000);
    expect(parse('tiền nhà 2 triệu')?.note).toBe('tiền nhà');
    expect(parse('bánh 45.000đ')?.amount).toBe(45_000);
    expect(parse('không có số')).toBeNull();
  });

  it('takes dates and a plus sign for money in', () => {
    expect(parse('phở 60k hôm qua')).toMatchObject({ date: '2026-12-06', note: 'phở', categoryId: 'food.eating_out' });
    expect(parse('lẩu 500k 28/12')?.date).toBe('2025-12-28');
    expect(parse('+200k lì xì')).toMatchObject({ type: 'income', amount: 200_000, categoryId: 'gifted' });
    expect(parse('+300k bán áo cũ')).toMatchObject({ type: 'income', categoryId: 'other_income' });
  });

  it('prefers what the same note was recorded as before', () => {
    const data = addTransaction(setup(), {
      type: 'expense', amount: 80_000, date: '2026-12-01', categoryId: 'friends.parties', sourceId: 'momo', note: 'Cơm tấm Ba Ghiền',
    });
    // "cơm" alone would be Ăn ngoài; the full note was recorded under Tiệc, paid by MoMo.
    expect(parse('cơm tấm ba ghiền 90k', data)).toMatchObject({ categoryId: 'friends.parties', sourceId: 'momo' });
    expect(parse('cơm 40k', data)).toMatchObject({ categoryId: 'food.eating_out' });
  });

  it('reads a pasted bank balance message', () => {
    expect(
      parse('SD TK 0071000123456 -45,000VND luc 06-12-2026 10:20:11. SD 1,234,567VND. Ref 123. ND: Thanh toan Highlands Coffee'),
    ).toMatchObject({ type: 'expense', amount: 45_000, date: '2026-12-06', categoryId: 'food.coffee', note: 'Thanh toan Highlands Coffee' });
    expect(parse('TK 1903xxxx So tien GD:+5,000,000 So du:12,000,000 ND: NGUYEN VAN A chuyen tien')).toMatchObject({
      type: 'income', amount: 5_000_000, date: TODAY, categoryId: 'other_income',
    });
  });
});
