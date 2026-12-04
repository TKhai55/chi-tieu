const vndFormatter = new Intl.NumberFormat('vi-VN');

/**
 * Formats an integer VND amount, e.g. 1250000 -> "1.250.000 ₫". The space before ₫ is
 * non-breaking so the sign never wraps onto its own line.
 */
export function formatVND(amount: number): string {
  return `${vndFormatter.format(Math.round(amount))}\u00a0₫`;
}

/** Full amount for normal values, compact ("12,5tr") from 10 million up, for tight tiles. */
export function formatTileVND(amount: number): string {
  return Math.abs(amount) >= 10_000_000 ? formatCompactVND(amount) : formatVND(amount);
}

const compactFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** Short form for chart axes and tight spots: 450k, 12,5tr, 1,2 tỷ. */
export function formatCompactVND(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  // Thresholds sit just below each unit so 999.999 reads "1tr", not "1.000k".
  if (abs >= 999_950_000) return `${sign}${compactFormatter.format(abs / 1_000_000_000)} tỷ`;
  if (abs >= 999_950) return `${sign}${compactFormatter.format(abs / 1_000_000)}tr`;
  if (abs >= 999.5) return `${sign}${compactFormatter.format(abs / 1_000)}k`;
  return `${sign}${abs}`;
}
