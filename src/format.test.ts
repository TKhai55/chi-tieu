import { describe, expect, it } from 'vitest';
import { formatCompactVND, formatTileVND, formatVND } from './format';

describe('formatVND', () => {
  it('uses dot as thousands separator', () => {
    expect(formatVND(1250000)).toBe('1.250.000\u00a0₫');
  });

  it('formats zero and small amounts', () => {
    expect(formatVND(0)).toBe('0\u00a0₫');
    expect(formatVND(500)).toBe('500\u00a0₫');
  });

  it('formats negative amounts', () => {
    expect(formatVND(-30000)).toBe('-30.000\u00a0₫');
  });
});

describe('formatCompactVND', () => {
  it.each([
    [0, '0'],
    [450_000, '450k'],
    [1_500, '1,5k'],
    [12_500_000, '12,5tr'],
    [20_000_000, '20tr'],
    [1_230_000_000, '1,2 tỷ'],
    [-300_000, '-300k'],
    [999_999, '1tr'],
  ])('%d -> %s', (amount, expected) => {
    expect(formatCompactVND(amount)).toBe(expected);
  });
});

describe('formatTileVND', () => {
  it('stays exact below 10 million and goes compact above', () => {
    expect(formatTileVND(3_520_000)).toBe('3.520.000\u00a0₫');
    expect(formatTileVND(-12_500_000)).toBe('-12,5tr');
  });
});
