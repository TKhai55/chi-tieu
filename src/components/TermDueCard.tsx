import { PiggyBank } from 'lucide-react';
import { formatVND } from '../format';
import { IconBadge, sourceKindIcon } from '../icons';
import { formatWeekdayDate } from '../payday';
import type { TermStatus } from '../termDeposits';

interface Props {
  deposits: TermStatus[];
  onRenew: (status: TermStatus) => void;
  onSettle: (status: TermStatus) => void;
}

/** Term deposits maturing within a few days: roll over or close. */
export default function TermDueCard({ deposits, onRenew, onSettle }: Props) {
  if (deposits.length === 0) return null;
  return (
    <div className="due-group">
      <h4 className="due-group-title">
        <PiggyBank size={15} aria-hidden="true" /> Sổ tiết kiệm đáo hạn
      </h4>
      <ul className="budget-list">
        {deposits.map((d) => (
          <li key={d.account.id} className="plan-item">
            <IconBadge style={sourceKindIcon('savings')} size={34} />
            <div className="breakdown-main">
              <div className="breakdown-top">
                <span className="plan-label">{d.account.name}</span>
                <span className="breakdown-amount text-good">+{formatVND(d.interest)} lãi</span>
              </div>
              <div className="plan-status">
                <span className="muted">
                  {formatWeekdayDate(d.maturity)}
                  {d.daysLeft < 0 ? ` · đã đáo hạn ${-d.daysLeft} ngày` : d.daysLeft === 0 ? ' · hôm nay' : ` · còn ${d.daysLeft} ngày`}
                </span>
              </div>
              {d.daysLeft <= 0 && (
                <div className="row-actions wrap-actions">
                  <button type="button" className="done-toggle on" onClick={() => onRenew(d)}>
                    Tái tục
                  </button>
                  <button type="button" className="done-toggle" onClick={() => onSettle(d)}>
                    Tất toán
                  </button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
