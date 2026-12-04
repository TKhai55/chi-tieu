import { CalendarClock } from 'lucide-react';
import { parentCategoryId } from '../categories';
import { formatVND } from '../format';
import { categoryIcon, IconBadge, subcategoryIcon, TRANSFER_ICON } from '../icons';
import type { Occurrence } from '../recurring';
import type { AppData } from '../types';

interface Props {
  data: AppData;
  due: Occurrence[];
  onRecord: (o: Occurrence) => void;
  onSkip: (o: Occurrence) => void;
}

function ddmm(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}`;
}

/** Recurring payments that are due: record (asking the amount if it varies) or skip. */
export default function DueCard({ data, due, onRecord, onSkip }: Props) {
  if (due.length === 0) return null;
  return (
    <div className="due-group">
      <h4 className="due-group-title">
        <CalendarClock size={15} aria-hidden="true" /> Định kỳ đến hạn
      </h4>
      <ul className="budget-list">
        {due.map((o) => {
          const r = o.rule;
          const parent = parentCategoryId(data, r.categoryId);
          const icon =
            r.type === 'transfer'
              ? TRANSFER_ICON
              : parent === r.categoryId
                ? categoryIcon(parent)
                : subcategoryIcon(r.categoryId, parent);
          return (
            <li key={`${r.id}-${o.date}`} className="plan-item">
              <IconBadge style={icon} size={34} />
              <div className="breakdown-main">
                <div className="breakdown-top">
                  <span className="plan-label">{r.label}</span>
                  <span className="breakdown-amount">
                    {r.estimated ? '~' : ''}
                    {formatVND(r.amount)}
                  </span>
                </div>
                <div className="plan-status">
                  <span className="muted">Ngày {ddmm(o.date)}</span>
                  <button type="button" onClick={() => onSkip(o)}>
                    Bỏ qua
                  </button>
                  <button type="button" className="done-toggle on" onClick={() => onRecord(o)}>
                    {r.estimated ? 'Nhập số' : 'Ghi'}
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
