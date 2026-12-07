import { totals } from '../balances';
import { allowance, balancePlan } from '../budget';
import { todayISO } from '../dates';
import { formatTileVND as formatVND } from '../format';
import { periodOf } from '../periods';
import type { AppData } from '../types';

/** At-a-glance money left: spendable balance, and this week's / today's allowance if budgeted. */
export default function SummaryStrip({ data }: { data: AppData }) {
  const today = todayISO();
  const { spendable } = totals(data);
  const plan = data.budget.mode === 'balance' ? balancePlan(data, today) : null;
  const left = plan ? null : allowance(data, periodOf(data.settings, today), today);

  if (plan) {
    const next = plan.nextWeeks[0];
    return (
      <div className="summary-strip">
        <div>
          <span className="muted">Có thể chi</span>
          <strong className={plan.spendable < 0 ? 'text-danger' : ''}>{formatVND(plan.spendable)}</strong>
        </div>
        <div>
          <span className="muted">Tuần này còn</span>
          <strong className={plan.weekRemaining < 0 ? 'text-danger' : ''}>
            {formatVND(plan.weekRemaining)}
          </strong>
        </div>
        <div>
          <span className="muted">{next ? 'Tuần sau ~' : 'Tới lương còn'}</span>
          <strong>{formatVND(next ? next.amount : plan.available)}</strong>
        </div>
      </div>
    );
  }

  return (
    <div className="summary-strip">
      <div>
        <span className="muted">Có thể chi</span>
        <strong className={spendable < 0 ? 'text-danger' : ''}>{formatVND(spendable)}</strong>
      </div>
      {left ? (
        <>
          <div>
            <span className="muted">Tuần này còn</span>
            <strong className={left.weekRemaining < 0 ? 'text-danger' : ''}>
              {formatVND(left.weekRemaining)}
            </strong>
          </div>
          <div>
            <span className="muted">Hôm nay còn</span>
            <strong className={left.todayRemaining < 0 ? 'text-danger' : ''}>
              {formatVND(left.todayRemaining)}
            </strong>
          </div>
        </>
      ) : (
        <div className="summary-hint muted">Đặt budget ở tab Budget để thấy tuần này còn tiêu được bao nhiêu.</div>
      )}
    </div>
  );
}
