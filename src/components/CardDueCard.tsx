import { CreditCard } from 'lucide-react';
import { formatVND } from '../format';
import { IconBadge, sourceKindIcon } from '../icons';
import { formatWeekdayDate } from '../payday';
import type { StatementInfo } from '../statements';
import type { Source } from '../types';

interface Props {
  reminders: { card: Source; info: StatementInfo }[];
  onPay: (card: Source, info: StatementInfo) => void;
}

/** Card statements due within a few days (or overdue), with a one-tap payment. */
export default function CardDueCard({ reminders, onPay }: Props) {
  if (reminders.length === 0) return null;
  return (
    <div className="due-group">
      <h4 className="due-group-title">
        <CreditCard size={15} aria-hidden="true" /> Thanh toán thẻ
      </h4>
      <ul className="budget-list">
        {reminders.map(({ card, info }) => {
          const overdue = info.daysLeft !== null && info.daysLeft < 0;
          return (
            <li key={card.id} className="plan-item">
              <IconBadge style={sourceKindIcon(card.kind)} size={34} />
              <div className="breakdown-main">
                <div className="breakdown-top">
                  <span className="plan-label">{card.name}</span>
                  <span className={`breakdown-amount ${overdue ? 'text-danger' : ''}`}>
                    {formatVND(info.remaining)}
                  </span>
                </div>
                <div className="plan-status">
                  <span className={overdue ? 'text-danger' : 'muted'}>
                    {info.dueDate && formatWeekdayDate(info.dueDate)}
                    {info.daysLeft !== null &&
                      (overdue
                        ? ` · quá hạn ${-info.daysLeft} ngày`
                        : info.daysLeft === 0
                          ? ' · hạn hôm nay'
                          : ` · còn ${info.daysLeft} ngày`)}
                  </span>
                  <button type="button" className="done-toggle on" onClick={() => onPay(card, info)}>
                    Trả ngay
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
