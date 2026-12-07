import { MAX_AMOUNT, parseNumber } from './amount';
import { adjustBalance } from './balances';
import { ValidationError } from './errors';
import { normalizeText } from './filters';
import type { AppData } from './types';

/** Where to look the price up (the app does not fetch it: no free official source). */
export const GOLD_PRICE_URL = 'https://sjc.com.vn';

export const CHI_PER_LUONG = 10;

export function goldValue(chi: number, pricePerLuong: number): number {
  return Math.round((chi / CHI_PER_LUONG) * pricePerLuong);
}

/**
 * A price per lượng as people copy it: "152.000.000", "152tr", "152,5 triệu", or the
 * thousands shown on price boards ("152.000" = 152 triệu).
 */
export function parseGoldPrice(text: string): number | null {
  const m = /^([\d.,]+)\s*(tr|trieu|k|nghin|ngan|d|vnd)?$/.exec(normalizeText(text).replace(/\s+/g, ' ').replace(/\/.*$/, '').trim());
  if (!m) return null;
  const n = parseNumber(m[1]);
  if (n === null || n <= 0) return null;
  const unit = m[2] === 'tr' || m[2] === 'trieu' ? 1e6 : m[2] === 'k' || m[2] === 'nghin' || m[2] === 'ngan' ? 1e3 : 1;
  let price = n * unit;
  if (unit === 1 && price < 1_000_000) price *= 1000;
  price = Math.round(price);
  return price <= MAX_AMOUNT ? price : null;
}

/** Revalues the gold at this price: the balance moves to quantity × price (the gap as an adjustment). */
export function updateGoldPrice(data: AppData, sourceId: string, price: number, date: string): AppData {
  const source = data.sources.find((s) => s.id === sourceId);
  if (!source?.gold) throw new ValidationError('Tài khoản này không có vàng.');
  if (!Number.isInteger(price) || price <= 0 || price > MAX_AMOUNT) throw new ValidationError('Giá vàng không hợp lệ.');
  const adjusted = adjustBalance(data, sourceId, goldValue(source.gold.chi, price), date);
  return {
    ...adjusted,
    sources: adjusted.sources.map((s) => (s.id === sourceId ? { ...s, gold: { ...s.gold!, price, priceDate: date } } : s)),
  };
}
