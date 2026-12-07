import type { AppData, ForeignAmount, Transaction } from './types';

/** Currencies offered when spending abroad; the amount is still recorded in VND at the given rate. */
export const CURRENCIES: { code: string; label: string }[] = [
  { code: 'USD', label: 'Đô la Mỹ' },
  { code: 'EUR', label: 'Euro' },
  { code: 'JPY', label: 'Yên Nhật' },
  { code: 'KRW', label: 'Won Hàn' },
  { code: 'CNY', label: 'Nhân dân tệ' },
  { code: 'THB', label: 'Baht Thái' },
  { code: 'SGD', label: 'Đô Singapore' },
  { code: 'TWD', label: 'Đài tệ' },
  { code: 'HKD', label: 'Đô Hồng Kông' },
  { code: 'MYR', label: 'Ringgit Malaysia' },
  { code: 'IDR', label: 'Rupiah Indonesia' },
  { code: 'PHP', label: 'Peso Philippines' },
  { code: 'LAK', label: 'Kíp Lào' },
  { code: 'KHR', label: 'Riel Campuchia' },
  { code: 'AUD', label: 'Đô Úc' },
  { code: 'GBP', label: 'Bảng Anh' },
];

export function isCurrency(code: string): boolean {
  return CURRENCIES.some((c) => c.code === code);
}

/** The VND recorded for a foreign amount. */
export function toVND(amount: number, rate: number): number {
  return Math.round(amount * rate);
}

/** "12,50 US$", "1.500 ¥" */
export function formatForeign(f: Pick<ForeignAmount, 'currency' | 'amount'>): string {
  try {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: f.currency }).format(f.amount);
  } catch {
    return `${f.amount} ${f.currency}`;
  }
}

/** "25.400" — a rate as typed back into the form. */
export function formatRate(rate: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(rate);
}

/** The rate used last time for this currency, so the next entry starts with it. */
export function lastRate(data: AppData, currency: string): number | undefined {
  let best: Transaction | undefined;
  for (const t of data.transactions) {
    if (t.foreign?.currency === currency && (!best || t.date >= best.date)) best = t;
  }
  return best?.foreign?.rate;
}

/** During a trip, new spending starts in the currency last used for that trip. */
export function eventCurrency(data: AppData, eventId: string): string | undefined {
  let best: Transaction | undefined;
  for (const t of data.transactions) {
    if (t.eventId === eventId && t.foreign && (!best || t.date >= best.date)) best = t;
  }
  return best?.foreign?.currency;
}
