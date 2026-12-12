import { describe, expect, it } from 'vitest';
import { addPerson, debtMoveLabel, debtTotals, NEW_PERSON_ID } from './debts';
import { openNewPerson, parseQuickText } from './quickText';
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

describe('parseQuickText with people', () => {
  const withPeople = () => addPerson(addPerson(setup(), { name: 'Nam', owed: 0 }, 'nam'), { name: 'chị Lan', owed: 0 }, 'lan');

  it('reads lending: you paid for them or gave them money', () => {
    const data = withPeople();
    expect(parse('trả hộ Nam cơm 50k vcb', data)).toEqual({
      type: 'transfer', amount: 50_000, date: TODAY, categoryId: '', sourceId: 'vcb', toSourceId: 'nam', note: 'cơm',
    });
    const lend = parse('cho Nam vay 2tr', data)!;
    expect(lend).toMatchObject({ type: 'transfer', toSourceId: 'nam', note: '' });
    expect(debtMoveLabel(data, lend)).toBe('Cho Nam vay');
  });

  it('reads spending they paid for, from their book', () => {
    const data = withPeople();
    expect(parse('Nam trả hộ cơm 50k', data)).toMatchObject({ type: 'expense', categoryId: 'food.eating_out', sourceId: 'nam', note: 'cơm' });
    expect(parse('mượn chị Lan ăn trưa 60k hôm qua', data)).toMatchObject({
      type: 'expense', categoryId: 'food.eating_out', sourceId: 'lan', date: '2026-12-06', note: 'ăn trưa',
    });
  });

  it('reads borrowing money, and leaves names that are just part of the note', () => {
    const data = withPeople();
    const borrow = parse('vay Nam 2tr momo', data)!;
    expect(borrow).toMatchObject({ type: 'transfer', sourceId: 'nam', toSourceId: 'momo' });
    expect(debtMoveLabel(data, borrow)).toBe('Vay Nam');
    expect(parse('quà sinh nhật Nam 300k', data)).toMatchObject({ type: 'expense', note: 'quà sinh nhật Nam' });
  });
});

describe('parseQuickText dates', () => {
  // TODAY is Monday 2026-12-07.
  const dateOf = (text: string) => parse(text)?.date;

  it('reads days of the week, this one and last one', () => {
    expect(dateOf('cà phê 45k thứ 2')).toBe('2026-12-07');
    expect(dateOf('phở 60k chủ nhật')).toBe('2026-12-06');
    expect(dateOf('phở 60k t6')).toBe('2026-12-04');
    expect(dateOf('lẩu 500k thứ sáu tuần trước')).toBe('2026-12-04');
    expect(dateOf('cà phê 45k thứ 2 tuần trước')).toBe('2026-11-30');
    expect(dateOf('ăn tối 300k tuần trước')).toBe('2026-11-30');
  });

  it('reads a day of the month and days ago', () => {
    expect(dateOf('điện 500k ngày 5')).toBe('2026-12-05');
    expect(dateOf('điện 500k ngày 20')).toBe('2026-11-20');
    expect(dateOf('điện 500k ngày 5 tháng trước')).toBe('2026-11-05');
    expect(dateOf('quà 300k ngày 24 tháng 12')).toBe('2025-12-24');
    expect(dateOf('grab 80k 3 ngày trước')).toBe('2026-12-04');
    expect(dateOf('cơm 50k hôm nay')).toBe(TODAY);
  });

  it('keeps the amount and the note apart from the date', () => {
    expect(parse('cà phê 45k thứ 2 tuần trước momo')).toMatchObject({ amount: 45_000, note: 'cà phê', sourceId: 'momo' });
    expect(parse('lương thứ 5 triệu')).toMatchObject({ amount: 5_000_000, date: TODAY });
    expect(parse('ngày 31 cơm 50k')?.date).toBe('2026-10-31');
  });
});

describe('parseQuickText short forms', () => {
  it('reads the short forms people type', () => {
    expect(parse('ts 45k')).toMatchObject({ categoryId: 'food.coffee', note: 'ts' });
    expect(parse('nạp đt 100k')?.categoryId).toBe('bills.phone');
    expect(parse('mua đt 8tr')?.categoryId).toBe('shopping.electronics');
    expect(parse('đc tặng 500k')).toMatchObject({ type: 'income', categoryId: 'gifted' });
    expect(parse('quà sn 300k')?.categoryId).toBe('gifts.presents');
    expect(parse('bún bò 40k hum qua')).toMatchObject({ date: '2026-12-06', note: 'bún bò' });
    expect(parse('ăn sáng 30k hqa')?.date).toBe('2026-12-06');
  });
});

describe('parseQuickText borrowing from someone new', () => {
  const withNam = () => addPerson(setup(), { name: 'Nam', owed: 0 }, 'nam');

  it('reads more ways of saying it', () => {
    expect(parse('mượn tiền Nam 200k', withNam())).toMatchObject({ type: 'transfer', sourceId: 'nam', note: '' });
    expect(parse('Nam cho mượn 100k vcb', withNam())).toMatchObject({ type: 'transfer', sourceId: 'nam', toSourceId: 'vcb' });
  });

  it('opens a debt book for a name it does not know', () => {
    const quick = parse('mượn chị lan ăn trưa 60k', withNam())!;
    expect(quick).toMatchObject({ type: 'expense', categoryId: 'food.eating_out', newPerson: 'chị Lan', note: 'ăn trưa' });
    const { data, input } = openNewPerson(withNam(), quick, 'lan');
    expect(input).toMatchObject({ sourceId: 'lan' });
    expect(input).not.toHaveProperty('newPerson');
    expect(debtTotals(addTransaction(data, input))).toEqual({ owedToYou: 0, youOwe: 60_000 });
    expect(parse('Hùng trả hộ 50k', withNam())).toMatchObject({ newPerson: 'Hùng', sourceId: NEW_PERSON_ID });
    expect(parse('cho Tuấn vay 1tr', withNam())).toMatchObject({ type: 'transfer', newPerson: 'Tuấn', toSourceId: NEW_PERSON_ID });
  });

  it('does not take ordinary words for names', () => {
    for (const line of ['trả hộ tiền điện 500k', 'tạm ứng 5tr', 'mượn tiền 200k', 'cơm trả hộ 50k']) {
      expect(parse(line)).not.toHaveProperty('newPerson');
    }
  });
});
