import { describe, expect, it } from 'vitest';
import { amountFromExpression, evaluate, pressKey } from './amount';

describe('evaluate', () => {
  it.each([
    ['50000', 50_000],
    ['45+30', 75],
    ['100−30', 70],
    ['2+3×4', 14],
    ['20÷4−1', 4],
    ['10×3÷4', 7.5],
    ['50+', 50],
  ])('%s = %d', (expression, expected) => {
    expect(evaluate(expression)).toBe(expected);
  });

  it.each(['', '+', '5÷0', 'abc', '1.5'])('rejects %j', (expression) => {
    expect(evaluate(expression)).toBeNull();
  });
});

describe('amountFromExpression', () => {
  it.each([
    ['50', 50_000],
    ['45+30', 75_000],
    ['1000', 1_000],
    ['1250000', 1_250_000],
    ['300000÷4', 75_000],
    ['100000÷3', 33_333],
  ])('%s -> %d', (expression, expected) => {
    expect(amountFromExpression(expression)).toBe(expected);
  });

  it.each(['', '0', '30−50', '5÷0'])('rejects %j', (expression) => {
    expect(amountFromExpression(expression)).toBeNull();
  });
});

describe('pressKey', () => {
  const type = (keys: string[]) => keys.reduce(pressKey, '');

  it('builds numbers and expressions', () => {
    expect(type(['5', '000', '+', '3', '0', '000'])).toBe('5000+30000');
  });

  it('replaces a trailing operator instead of stacking two', () => {
    expect(type(['5', '+', '×'])).toBe('5×');
  });

  it('ignores operators and 000 at the start', () => {
    expect(type(['+', '000', '7'])).toBe('7');
  });

  it('drops a leading zero', () => {
    expect(type(['0', '5'])).toBe('5');
    expect(type(['0', '0'])).toBe('0');
  });

  it('supports backspace, clear and equals', () => {
    expect(type(['1', '2', '⌫'])).toBe('1');
    expect(type(['1', '2', 'C'])).toBe('');
    expect(type(['4', '5', '+', '3', '0', '='])).toBe('75');
  });

  it('keeps the expression when equals would go negative', () => {
    expect(type(['3', '−', '5', '='])).toBe('3−5');
  });

  it('caps very long numbers', () => {
    expect(type(Array(20).fill('9')).length).toBe(13);
  });
});
