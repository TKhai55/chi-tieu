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
