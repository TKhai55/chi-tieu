import { ArrowDownToLine } from 'lucide-react';
import type { TopUpNeed } from '../credit';
import { formatVND } from '../format';
import { IconBadge, sourceKindIcon } from '../icons';

interface Props {
  needs: TopUpNeed[];
  onTopUp: (need: TopUpNeed) => void;
}

/** Accounts that pay cards but hold less than the cards owe (or, for a reserve, card spending not moved in yet). */
export default function TopUpCard({ needs, onTopUp }: Props) {
  if (needs.length === 0) return null;
  return (
    <div className="due-group">
      <h4 className="due-group-title">
        <ArrowDownToLine size={15} aria-hidden="true" /> Nạp tiền trả thẻ
      </h4>
      <ul className="budget-list">
        {needs.map((need) => (
          <li key={need.payer.id} className="plan-item">
            <IconBadge style={sourceKindIcon(need.payer.kind)} size={34} />
            <div className="breakdown-main">
              <div className="breakdown-top">
                <span className="plan-label">
                  {need.reserve ? `Chuyển vào ${need.payer.name}` : `${need.payer.name} còn thiếu`}
                </span>
                <span className="breakdown-amount text-danger">{formatVND(need.short)}</span>
              </div>
              <div className="plan-status">
                <span className="muted">
                  để trả {need.cards.map((c) => c.name).join(', ')} (đang nợ {formatVND(need.owed)})
                </span>
                <button type="button" className="done-toggle on" onClick={() => onTopUp(need)}>
                  Chuyển vào
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
