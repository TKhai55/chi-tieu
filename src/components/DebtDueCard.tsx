import { HandCoins } from 'lucide-react';
import { formatVND } from '../format';
import { IconBadge, sourceKindIcon } from '../icons';
import { formatWeekdayDate } from '../payday';
import type { Source } from '../types';

interface Props {
  /** staleDays: no agreed date, nothing happened for this many days. */
  reminders: { person: Source; balance: number; daysLeft: number; staleDays?: number }[];
  onSettle: (person: Source, balance: number) => void;
}

/** Debts whose agreed payback date is near or past, or left alone for a month. */
export default function DebtDueCard({ reminders, onSettle }: Props) {
  if (reminders.length === 0) return null;
  return (
    <div className="due-group">
      <h4 className="due-group-title">
        <HandCoins size={15} aria-hidden="true" /> Nhắc nợ
      </h4>
      <ul className="budget-list">
        {reminders.map(({ person, balance, daysLeft, staleDays }) => (
          <li key={person.id} className="plan-item">
            <IconBadge style={sourceKindIcon('person')} size={34} />
            <div className="breakdown-main">
              <div className="breakdown-top">
                <span className="plan-label">
                  {staleDays !== undefined
                    ? balance > 0
                      ? `${person.name} còn nợ bạn`
                      : `Bạn còn nợ ${person.name}`
                    : balance > 0
                      ? `${person.name} hẹn trả bạn`
                      : `Bạn hẹn trả ${person.name}`}
                </span>
                <span className={`breakdown-amount ${balance > 0 ? 'text-good' : 'text-danger'}`}>{formatVND(Math.abs(balance))}</span>
              </div>
              <div className="plan-status">
                {staleDays !== undefined ? (
                  <span className="muted">{staleDays} ngày chưa có gì mới</span>
                ) : (
                  <span className={daysLeft < 0 ? 'text-danger' : 'muted'}>
                    {formatWeekdayDate(person.dueDate!)}
                    {daysLeft < 0 ? ` · quá hạn ${-daysLeft} ngày` : daysLeft === 0 ? ' · hôm nay' : ` · còn ${daysLeft} ngày`}
                  </span>
                )}
                <button type="button" className="done-toggle on" onClick={() => onSettle(person, balance)}>
                  {balance > 0 ? 'Đã thu' : 'Trả ngay'}
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
