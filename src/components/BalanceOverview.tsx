import { ChevronDown, Pencil } from 'lucide-react';
import { useState } from 'react';
import type { BalancePlan } from '../budget';
import { ValidationError } from '../errors';
import { formatVND } from '../format';
import { formatWeekdayDate } from '../payday';
import { updateRule } from '../recurring';
import type { AppData } from '../types';
import { useDialogs } from './Dialogs';
import { RuleEditor } from './RecurringSettings';

function ddmm(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}`;
}

function weightingNote(plan: BalancePlan): string {
  const { source, weeks, weekendShare } = plan.weighting;
  const share = Math.round(weekendShare * 100);
  switch (source) {
    case 'learned':
      return `Tuần lẻ chia theo thói quen ${weeks} tuần gần nhất của bạn (T7 + CN ≈ ${share}%).`;
    case 'learning':
      return `Đang chia đều theo ngày; sau 3 tuần ghi chép app sẽ chia theo thói quen của bạn (đã có ${weeks}).`;
    case 'custom':
      return `Tuần lẻ chia theo tỉ lệ bạn đặt: T7 + CN ≈ ${share}%.`;
    default:
      return 'Tuần lẻ chia đều theo số ngày.';
  }
}

interface Props {
  plan: BalancePlan;
  data: AppData;
  onChange: (data: AppData) => void;
}

/** Balance mode: this week's money, where it comes from, and the weeks until payday. */
export default function BalanceOverview({ plan, data, onChange }: Props) {
  const { toast } = useDialogs();
  const [showRecurring, setShowRecurring] = useState(false);
  const [editingRule, setEditingRule] = useState<string | null>(null);
  const rule = data.recurring.find((r) => r.id === editingRule);
  const spentRatio = plan.weekAllowance > 0 ? Math.min(plan.weekSpent / plan.weekAllowance, 1) : 1;
  return (
    <>
      <div className={`hero budget-hero ${plan.weekRemaining < 0 ? 'negative' : ''}`}>
        <div className="hero-label">
          Tuần này còn tiêu được ({ddmm(plan.weekStart)} – {ddmm(plan.weekEnd)})
        </div>
        <div className="hero-value">{formatVND(plan.weekRemaining)}</div>
        <div className="hero-meter" aria-hidden="true">
          <span style={{ width: `${spentRatio * 100}%` }} />
        </div>
        <div className="hero-sub stats-hero-sub">
          <span>
            Đã tiêu {formatVND(plan.weekSpent)} / {formatVND(plan.weekAllowance)}
          </span>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title">Tiền để tiêu tới kỳ lương</h3>
        <dl className="budget-lines">
          <div>
            <dt>Có thể chi (các tài khoản tiêu)</dt>
            <dd>{formatVND(plan.spendable)}</dd>
          </div>
          <div>
            <dt>− Khoản sắp chi còn giữ</dt>
            <dd>{formatVND(plan.reserved - plan.recurringReserved)}</dd>
          </div>
          {plan.recurringReserved > 0 && (
            <div className="recurring-line">
              <dt>
                <button
                  type="button"
                  className="link-button recurring-toggle"
                  aria-expanded={showRecurring}
                  onClick={() => setShowRecurring(!showRecurring)}
                >
                  − Định kỳ trước lương ({plan.recurringDue.length})
                  <ChevronDown size={14} aria-hidden="true" className={showRecurring ? 'flipped' : ''} />
                </button>
              </dt>
              <dd>{formatVND(plan.recurringReserved)}</dd>
            </div>
          )}
          {showRecurring && plan.recurringReserved > 0 && (
            <ul className="recurring-due-list">
              {plan.recurringDue.map((o) => (
                <li key={`${o.rule.id}:${o.date}`}>
                  <span className="recurring-due-name">
                    {o.rule.label}
                    <span className="muted"> · {ddmm(o.date)}</span>
                  </span>
                  <span>{formatVND(o.rule.amount)}</span>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Sửa ${o.rule.label}`}
                    onClick={() => setEditingRule(o.rule.id)}
                  >
                    <Pencil size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="total-line">
            <dt>= Để tiêu đến hết {ddmm(plan.lastDay)}</dt>
            <dd className={plan.available < 0 ? 'text-danger' : ''}>{formatVND(plan.available)}</dd>
          </div>
        </dl>
        <p className="muted form-note">
          Lương dự kiến {formatWeekdayDate(plan.payday.expected)}
          {plan.payday.reason && ` (ngày ${ddmm(plan.payday.nominal)} là ${plan.payday.reason})`}.
        </p>
      </div>

      {rule && (
        <RuleEditor
          key={rule.id}
          data={data}
          initial={rule}
          onSave={(input) => {
            try {
              onChange(updateRule(data, rule.id, input));
              setEditingRule(null);
              toast(`Đã sửa "${input.label?.trim() || rule.label}"`);
              return true;
            } catch (e) {
              if (e instanceof ValidationError) toast(e.message);
              else throw e;
              return false;
            }
          }}
          onCancel={() => setEditingRule(null)}
        />
      )}

      {plan.nextWeeks.length > 0 && (
        <div className="card">
          <h3 className="card-title">Các tuần tới (dự kiến)</h3>
          <ul className="week-list">
            {plan.nextWeeks.map((w) => (
              <li key={w.start}>
                <span>
                  {ddmm(w.start)} – {ddmm(w.end)}
                </span>
                <strong className={w.amount < 0 ? 'text-danger' : ''}>{formatVND(w.amount)}</strong>
              </li>
            ))}
          </ul>
          <p className="muted form-note">
            Tính lại mỗi khi bạn ghi chi tiêu: tuần này dư thì các tuần sau tăng, lố thì giảm.{' '}
            {weightingNote(plan)}
          </p>
        </div>
      )}
    </>
  );
}
