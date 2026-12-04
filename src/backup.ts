import { toISODate, todayISO } from './dates';
import { ValidationError } from './errors';
import { daysBetween } from './periods';
import { normalizeData } from './storage';
import type { AppData } from './types';

const APP_ID = 'expense-app';

interface BackupFile {
  app: typeof APP_ID;
  exportedAt: string;
  data: AppData;
}

export function backupFileName(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `chi-tieu-sao-luu-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

export function createBackup(data: AppData, now: Date): string {
  const file: BackupFile = { app: APP_ID, exportedAt: now.toISOString(), data };
  return JSON.stringify(file, null, 2);
}

export interface ParsedBackup {
  data: AppData;
  exportedAt: string | null;
}

/** Reads a backup file; also accepts a bare data object. Throws ValidationError when unusable. */
export function parseBackup(text: string): ParsedBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ValidationError('File không phải bản sao lưu hợp lệ (không đọc được JSON).');
  }
  const isWrapped =
    typeof raw === 'object' && raw !== null && (raw as { app?: unknown }).app === APP_ID;
  const payload = isWrapped ? (raw as BackupFile).data : raw;
  let data: AppData;
  try {
    data = normalizeData(payload);
  } catch {
    throw new ValidationError('File không phải bản sao lưu của app này.');
  }
  if (!isWrapped && !Array.isArray((payload as { transactions?: unknown }).transactions)) {
    throw new ValidationError('File không phải bản sao lưu của app này.');
  }
  const ids = new Set(data.sources.map((s) => s.id));
  const broken = data.transactions.some(
    (t) => typeof t.id !== 'string' || typeof t.amount !== 'number' || !ids.has(t.sourceId),
  );
  if (broken) throw new ValidationError('Bản sao lưu bị lỗi: có giao dịch không hợp lệ.');
  return { data, exportedAt: isWrapped ? (raw as BackupFile).exportedAt : null };
}

/** Whole days since the last exported backup, or null if never backed up. */
export function daysSinceBackup(data: AppData, today: string = todayISO()): number | null {
  const last = data.settings.lastBackupAt;
  return last ? daysBetween(toISODate(new Date(last)), today) : null;
}
