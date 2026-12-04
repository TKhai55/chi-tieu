import { describe, expect, it } from 'vitest';
import { expectedPayday, holidayName, lastSalary, salaryReminder } from './payday';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';
import type { AppData, PaydayShift } from './types';

function withSettings(day = 10, shift: PaydayShift = 'before'): AppData {
  const data = createDefaultData();
  return { ...data, settings: { ...data.settings, periodStartDay: day, paydayShift: shift } };
}

function salary(data: AppData, date: string, amount = 20_000_000): AppData {
  return addTransaction(data, {
    type: 'income',
    amount,
    date,
    categoryId: 'salary',
    sourceId: 'bank',
    note: '',
  });
}

describe('holidayName', () => {
  it('knows fixed holidays and the Tết break', () => {
    expect(holidayName('2027-04-30')).toBe('ngày lễ');
    expect(holidayName('2027-09-02')).toBe('ngày lễ');
    expect(holidayName('2027-02-04')).toBe('Tết'); // 2 days before mùng 1 (6/2)
    expect(holidayName('2027-02-10')).toBe('Tết'); // mùng 5
    expect(holidayName('2027-02-11')).toBeNull();
    expect(holidayName('2027-03-10')).toBeNull();
  });
});

describe('expectedPayday', () => {
  it('keeps a weekday payday', () => {
    expect(expectedPayday(withSettings(), '2026-12')).toEqual({
      nominal: '2026-12-10',
      expected: '2026-12-10',
      reason: null,
    });
  });

  it('moves a Sunday payday to the Friday before', () => {
    expect(expectedPayday(withSettings(), '2027-01')).toEqual({
      nominal: '2027-01-10',
      expected: '2027-01-08',
      reason: 'Chủ nhật',
    });
  });

  it('can move to the next working day or not at all', () => {
    expect(expectedPayday(withSettings(10, 'after'), '2027-01').expected).toBe('2027-01-11');
    expect(expectedPayday(withSettings(10, 'none'), '2027-01').expected).toBe('2027-01-10');
  });

  it('moves off a public holiday', () => {
    expect(expectedPayday(withSettings(30), '2027-04')).toEqual({
      nominal: '2027-04-30',
      expected: '2027-04-29',
      reason: 'ngày lễ',
    });
  });

  it('pays before the Tết break', () => {
    expect(expectedPayday(withSettings(), '2027-02')).toEqual({
      nominal: '2027-02-10',
      expected: '2027-02-03',
      reason: 'Tết',
    });
  });
});

describe('salaryReminder', () => {
  it('starts two days before the expected day', () => {
    const data = withSettings();
    expect(salaryReminder(data, '2027-01-05')).toBeNull();
    expect(salaryReminder(data, '2027-01-06')).toMatchObject({ due: false, payday: { expected: '2027-01-08' } });
    expect(salaryReminder(data, '2027-01-08')).toMatchObject({ due: true });
  });

  it('keeps reminding until a few days after the usual day', () => {
    const data = withSettings();
    expect(salaryReminder(data, '2027-01-13')).toMatchObject({ due: true });
    expect(salaryReminder(data, '2027-01-14')).toBeNull();
  });

  it('stops once a salary is entered, early or late', () => {
    expect(salaryReminder(salary(withSettings(), '2027-01-07'), '2027-01-08')).toBeNull();
    expect(salaryReminder(salary(withSettings(), '2027-01-12'), '2027-01-12')).toBeNull();
  });

  it('is not fooled by last month’s salary', () => {
    expect(salaryReminder(salary(withSettings(), '2026-12-10'), '2027-01-08')).toMatchObject({ due: true });
  });

  it('stays quiet for paydays before tracking started', () => {
    const data = withSettings();
    const tracked = { ...data, settings: { ...data.settings, trackingStart: '2027-01-14' } };
    expect(salaryReminder(tracked, '2027-01-13')).toBeNull();
  });
});

describe('lastSalary', () => {
  it('returns the most recently entered salary', () => {
    const data = salary(salary(withSettings(), '2026-11-10', 18_000_000), '2026-12-10', 20_000_000);
    expect(lastSalary(data)?.amount).toBe(20_000_000);
    expect(lastSalary(withSettings())).toBeNull();
  });
});
