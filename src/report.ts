import { findCategory, parentCategoryId } from './categories';
import { sortNewestFirst } from './transactions';
import type { AppData, Transaction } from './types';

const TYPE_LABELS: Record<Transaction['type'], string> = {
  expense: 'Chi',
  income: 'Thu',
  transfer: 'Chuyển tiền',
};

const HEADER = ['Ngày', 'Loại', 'Danh mục', 'Danh mục con', 'Số tiền', 'Tài khoản', 'Đến tài khoản', 'Ghi chú', 'Sự kiện', 'Ngoại tệ', 'Số tiền ngoại tệ', 'Tỉ giá'];

function cell(value: string | number): string {
  if (typeof value === 'number') return String(value);
  // Spreadsheet apps run text starting with these as a formula.
  const text = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Transactions as CSV, oldest first; the BOM makes Excel read Vietnamese correctly. */
export function transactionsCsv(data: AppData, transactions: Transaction[]): string {
  const sourceName = (id?: string) => (id ? (data.sources.find((s) => s.id === id)?.name ?? '') : '');
  const rows = sortNewestFirst(transactions)
    .reverse()
    .map((t) => {
      const parentId = t.type === 'transfer' ? '' : parentCategoryId(data, t.categoryId);
      const sub = data.subcategories.find((s) => s.id === t.categoryId);
      return [
        `${t.date.slice(8)}/${t.date.slice(5, 7)}/${t.date.slice(0, 4)}`,
        TYPE_LABELS[t.type],
        parentId ? (findCategory(parentId)?.label ?? parentId) : '',
        sub?.label ?? '',
        t.amount,
        sourceName(t.sourceId),
        sourceName(t.toSourceId),
        t.note,
        data.events.find((e) => e.id === t.eventId)?.name ?? '',
        t.foreign?.currency ?? '',
        t.foreign ? t.foreign.amount : '',
        t.foreign ? t.foreign.rate : '',
      ]
        .map(cell)
        .join(',');
    });
  return `﻿${[HEADER.join(','), ...rows].join('\r\n')}\r\n`;
}

export function csvFileName(label: string): string {
  return `chi-tieu-${label}.csv`;
}

/** The largest expenses, biggest first. */
export function topExpenses(transactions: Transaction[], count: number): Transaction[] {
  return transactions
    .filter((t) => t.type === 'expense')
    .sort((a, b) => b.amount - a.amount)
    .slice(0, count);
}
