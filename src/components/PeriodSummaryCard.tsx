import { PartyPopper, X } from 'lucide-react';
import { useState } from 'react';
import { categoryLabel } from '../categories';
import { formatVND } from '../format';
import { categoryIcon, IconBadge } from '../icons';
import type { PeriodSummary } from '../periodSummary';
import { relativeChange } from '../stats';
import type { AppData } from '../types';

const DISMISSED_KEY = 'expense-app:summary-dismissed';

function ddmm(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}`;
}

function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

/** The period that just ended: spent, saved, left over, and where most of it went. */
export default function PeriodSummaryCard({ data, summary }: { data: AppData; summary: PeriodSummary }) {
  const [dismissed, setDismissed] = useState(readDismissed);
  if (dismissed === summary.period.key) return null;

  const change =
    summary.previousExpense === null ? null : relativeChange(summary.expense, summary.previousExpense);
  const close = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, summary.period.key);
    } catch {
      // Private mode: it just shows again next time.
    }
    setDismissed(summary.period.key);
  };

  return (
    <div className="card period-summary">
      <div className="period-summary-head">
        <h3 className="card-title">
          <PartyPopper size={18} aria-hidden="true" /> Tổng kết kỳ {ddmm(summary.trackedFrom ?? summary.period.start)} –{' '}
          {ddmm(summary.period.end)}
        </h3>
        <button type="button" className="icon-button" aria-label="Đóng tổng kết" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <dl className="budget-lines">
        <div>
          <dt>Đã chi</dt>
          <dd>
            {formatVND(summary.expense)}
            {change !== null && Math.abs(change) >= 0.01 && (
              <span className={`change-tag ${change > 0 ? 'text-danger' : 'text-good'}`}>
                {' '}
                {change > 0 ? '↑' : '↓'}
                {Math.round(Math.abs(change) * 100)}%
              </span>
            )}
          </dd>
        </div>
        {summary.income > 0 && (
          <div>
            <dt>Đã thu</dt>
            <dd>{formatVND(summary.income)}</dd>
          </div>
        )}
        {summary.saved !== 0 && (
          <div>
            <dt>{summary.saved > 0 ? 'Để dành thêm' : 'Rút từ tiền để dành'}</dt>
            <dd>{formatVND(Math.abs(summary.saved))}</dd>
          </div>
        )}
        <div className="total-line">
          <dt>{summary.leftover >= 0 ? 'Cuối kỳ còn dư' : 'Cuối kỳ bị lố'}</dt>
          <dd className={summary.leftover >= 0 ? 'text-good' : 'text-danger'}>{formatVND(Math.abs(summary.leftover))}</dd>
        </div>
      </dl>
      {summary.top.length > 0 && (
        <>
          <h4 className="due-group-title">Tốn nhiều nhất</h4>
          <ul className="event-breakdown">
            {summary.top.map((slice) => (
              <li key={slice.id}>
                <IconBadge style={categoryIcon(slice.id)} size={24} />
                <span className="event-cat">{categoryLabel(data, slice.id)}</span>
                <strong>{formatVND(slice.amount)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="muted form-note">
        {change !== null && 'So với kỳ trước. '}"Còn dư" là tiền ở các tài khoản tiêu vào ngày cuối kỳ, trước lương mới.
      </p>
    </div>
  );
}
