export const MAX_AMOUNT = 1_000_000_000_000;

export const OPERATORS = ['+', '−', '×', '÷'] as const;
export type Operator = (typeof OPERATORS)[number];

const MAX_DIGITS_PER_NUMBER = 13;

function isOperator(ch: string): ch is Operator {
  return (OPERATORS as readonly string[]).includes(ch);
}

/**
 * Evaluates a keypad expression such as "45+30×2" with normal precedence.
 * A trailing operator is ignored so the preview works while typing.
 * Returns null for empty input or division by zero.
 */
export function evaluate(expression: string): number | null {
  const tokens = expression.match(/\d+|[+−×÷]/g) ?? [];
  if (tokens.join('') !== expression || tokens.length === 0) return null;
  if (isOperator(tokens.at(-1)!)) tokens.pop();
  if (tokens.length === 0 || isOperator(tokens[0]!)) return null;

  // First pass: × and ÷. Second pass: + and −.
  const terms: number[] = [Number(tokens[0])];
  const addOps: Operator[] = [];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i] as Operator;
    const value = Number(tokens[i + 1]);
    if (op === '×') terms[terms.length - 1] *= value;
    else if (op === '÷') {
      if (value === 0) return null;
      terms[terms.length - 1] /= value;
    } else {
      addOps.push(op);
      terms.push(value);
    }
  }
  return terms.reduce((sum, term, i) => (i === 0 ? term : addOps[i - 1] === '+' ? sum + term : sum - term));
}

/**
 * Turns a keypad expression into an integer VND amount, or null when unusable.
 * A result under 1000 means thousands ("50" -> 50.000), since smaller VND amounts don't occur.
 */
export function amountFromExpression(expression: string): number | null {
  const value = evaluate(expression);
  if (value === null) return null;
  const rounded = Math.round(value);
  if (!Number.isFinite(rounded) || rounded <= 0) return null;
  const amount = rounded < 1000 ? rounded * 1000 : rounded;
  return amount <= MAX_AMOUNT ? amount : null;
}

/** Applies one keypad key to an expression, keeping it well-formed. */
export function pressKey(expression: string, key: string): string {
  const last = expression.at(-1) ?? '';
  if (key === 'C') return '';
  if (key === '⌫') return expression.slice(0, -1);
  if (key === '=') {
    const value = evaluate(expression);
    return value === null || value < 0 ? expression : String(Math.round(value));
  }
  if (isOperator(key)) {
    if (expression === '') return '';
    return isOperator(last) ? expression.slice(0, -1) + key : expression + key;
  }
  if (/^\d+$/.test(key)) {
    const currentNumber = /\d*$/.exec(expression)![0];
    // No leading zeros: "0" then "5" becomes "5"; "000" on an empty number does nothing.
    if (currentNumber === '' && /^0+$/.test(key)) return key === '0' ? expression + '0' : expression;
    if (currentNumber === '0') {
      return /^0+$/.test(key) ? expression : expression.slice(0, -1) + key.replace(/^0+/, '');
    }
    if (currentNumber.length + key.length > MAX_DIGITS_PER_NUMBER) return expression;
    return expression + key;
  }
  return expression;
}

/**
 * Reads a number typed or exported in either style: "12,5", "12.50", "1.250.000", "1,250.5",
 * "1.250,5", "-45.000 ₫", "(45,000)". A single separator followed by exactly three digits is
 * a thousands separator ("1.250" = 1250); otherwise it is the decimal point.
 */
export function parseNumber(text: string): number | null {
  let s = text.trim().replace(/[\s ₫đĐ]|VND|vnd/g, '');
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/^[-−]/.test(s)) {
    negative = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) s = s.slice(1);
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let decimal: '.' | ',' | null = null;
  if (lastDot >= 0 && lastComma >= 0) decimal = lastDot > lastComma ? '.' : ',';
  else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',';
    const parts = s.split(sep);
    const grouped = parts.length > 1 && parts.slice(1).every((p) => p.length === 3) && /^[1-9]\d{0,2}$/.test(parts[0]);
    decimal = grouped ? null : parts.length === 2 ? sep : null;
    if (!grouped && parts.length > 2) return null;
  }
  if (decimal && s.split(decimal).length > 2) return null;
  const plain =
    decimal === null ? s.replace(/[.,]/g, '') : s.split(decimal === '.' ? ',' : '.').join('').replace(decimal, '.');
  const value = Number(plain);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}
