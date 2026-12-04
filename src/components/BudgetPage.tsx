import { Check, CircleCheck, OctagonAlert, Pencil, Target, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import {
  allowance,
  balancePlan,
  budgetSummary,
  categoryLimits,
  hasBudget,
  fixedAllowance,
  fixedItems,
  limitStatus,
  setFixedDone,
  type LimitStatus,
} from '../budget';
import { categoryLabel, findCategory, parentCategoryId } from '../categories';
import { todayISO } from '../dates';
import { formatVND } from '../format';
import { categoryIcon, IconBadge, subcategoryIcon } from '../icons';
import { periodByKey, periodOf, shiftKey } from '../periods';
import type { AppData } from '../types';
import BalanceOverview from './BalanceOverview';
import BudgetEditor from './BudgetEditor';
import { useDialogs } from './Dialogs';
import PeriodBar from './PeriodBar';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
}

const STATUS_TEXT: Record<LimitStatus, string> = {
  ok: 'Trong mức',
  warning: 'Sắp hết',
  over: 'Đã vượt',
};

function StatusLabel({ status }: { status: LimitStatus }) {
  const Icon = status === 'over' ? OctagonAlert : status === 'warning' ? TriangleAlert : CircleCheck;
  return (
    <span className={`status ${status}`}>
      <Icon size={14} aria-hidden="true" /> {STATUS_TEXT[status]}
    </span>
  );
}

function Meter({ value, max, status }: { value: number; max: number; status: LimitStatus }) {
  const ratio = max > 0 ? Math.min(value / max, 1) : 0;
  return (
    <span className={`meter status-meter ${status}`} aria-hidden="true">
      <span style={{ width: `${ratio * 100}%` }} />
    </span>
  );
}

function ddmm(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}`;
}

export default function BudgetPage({ data, onChange }: Props) {
  const { toast } = useDialogs();
  const today = todayISO();
  const [periodKey, setPeriodKey] = useState(() => periodOf(data.settings, today).key);
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <BudgetEditor
        data={data}
        period={periodByKey(data.settings, periodKey)}
        onSave={(next) => {
          onChange(next);
          setEditing(false);
          toast('Đã lưu budget');
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }

  const period = periodByKey(data.settings, periodKey);
  const periodBar = (
    <PeriodBar
      key={period.key}
      settings={data.settings}
      period={period}
      onNavigate={(delta) => setPeriodKey((key) => shiftKey(key, delta))}
      onSettingsChange={(settings) => onChange({ ...data, settings })}
    />
  );

  if (!hasBudget(data, period)) {
    return (
      <section>
        {periodBar}
        <div className="card empty-budget">
          <IconBadge style={{ Icon: Target, color: '#0b7fbf' }} size={56} />
          <h2>Chưa đặt budget</h2>
          <p className="muted">
            Đặt số tiền dự tính chi mỗi kỳ và ước lượng các khoản cố định (tiền nhà, hoá đơn…). App sẽ
            tính tuần này và hôm nay bạn còn tiêu được bao nhiêu.
          </p>
          <button type="button" className="primary block" onClick={() => setEditing(true)}>
            Đặt budget
          </button>
        </div>
      </section>
    );
  }

  const summary = budgetSummary(data, period, today);
  const items = fixedItems(data, period, today);
  const limits = categoryLimits(data, period);
  const balanceMode = data.budget.mode === 'balance';
  const isCurrent = periodOf(data.settings, today).key === period.key;
  const plan = balanceMode && isCurrent ? balancePlan(data, today) : null;
  const weekly = balanceMode ? null : allowance(data, period, today);
  const periodOver = today > period.end;
  const totalStatus = limitStatus(summary.spent, summary.total);

  function toggleDone(id: string, done: boolean) {
    const next = setFixedDone(data, period.key, id, done);
    onChange(next);
    if (!done) return;
    const item = items.find((i) => i.id === id);
    if (!item) return;
    const diff = item.estimate - item.actual;
    if (item.actual === 0) toast('Đã đánh dấu xong, không giữ tiền cho khoản này nữa');
    else if (diff > 0) toast(`Dư ${formatVND(diff)}, đã cộng vào tiền tiêu`);
    else if (diff < 0) toast(`Vượt ${formatVND(-diff)}, đã trừ vào tiền tiêu`);
  }

  const itemLabel = (id: string) => {
    const parentId = parentCategoryId(data, id);
    return parentId === id ? categoryLabel(data, id) : `${findCategory(parentId)?.label} · ${categoryLabel(data, id)}`;
  };

  return (
    <section>
      {periodBar}

      {plan && <BalanceOverview plan={plan} data={data} onChange={onChange} />}
      {balanceMode && isCurrent && !plan && (
        <div className="card">
          <h3 className="card-title">Đã tới ngày lương dự kiến</h3>
          <p className="muted">
            Nhập khoản thu Lương ở tab Giao dịch để bắt đầu kỳ mới; tiền tuần sẽ được chia lại.
          </p>
        </div>
      )}

      {weekly && (
        <div className={`hero budget-hero ${weekly.weekRemaining < 0 ? 'negative' : ''}`}>
          <div className="hero-label">
            Tuần này còn tiêu được ({ddmm(weekly.weekStart)} – {ddmm(weekly.weekEnd)})
          </div>
          <div className="hero-value">{formatVND(weekly.weekRemaining)}</div>
          <div className="hero-meter" aria-hidden="true">
            <span
              style={{
                width: `${weekly.weekAllowance > 0 ? Math.min(weekly.weekSpent / weekly.weekAllowance, 1) * 100 : 100}%`,
              }}
            />
          </div>
          <div className="hero-sub stats-hero-sub">
            <span>
              Hôm nay còn <strong>{formatVND(weekly.todayRemaining)}</strong>
            </span>
            <span>
              Đã chi tuần này {formatVND(weekly.weekSpent)} / {formatVND(weekly.weekAllowance)}
            </span>
          </div>
        </div>
      )}

      {!balanceMode && (
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">Budget kỳ {periodOver ? '(đã qua)' : 'này'}</h3>
            <StatusLabel status={totalStatus} />
          </div>
          {data.budget.mode === 'weekly' && (
            <p className="muted budget-mode-line">
              Theo tuần: {formatVND(data.budget.weeklyFlexible)}/tuần chi linh hoạt
            </p>
          )}
          <div className="big-progress">
            <strong>{formatVND(summary.spent)}</strong>
            <span className="muted"> / {formatVND(summary.total)}</span>
          </div>
          <Meter value={summary.spent} max={summary.total} status={totalStatus} />
          <dl className="budget-lines">
            <div>
              <dt>Cố định</dt>
              <dd>
                {formatVND(summary.fixedSpent)} <span className="muted">/ dự trù {formatVND(summary.fixedReserved)}</span>
              </dd>
            </div>
            <div>
              <dt>Linh hoạt</dt>
              <dd>
                {formatVND(summary.flexibleSpent)} <span className="muted">/ {formatVND(summary.flexiblePool)}</span>
                <div className={summary.flexibleRemaining < 0 ? 'text-danger' : 'text-good'}>
                  {summary.flexibleRemaining < 0 ? 'Lố ' : 'Còn '}
                  {formatVND(Math.abs(summary.flexibleRemaining))}
                </div>
              </dd>
            </div>
            <div>
              <dt>Ngoài budget</dt>
              <dd>{formatVND(summary.offBudgetSpent)}</dd>
            </div>
          </dl>
          {summary.fixedSavings !== 0 && (
            <p className="muted">
              Khoản cố định đã xong {summary.fixedSavings > 0 ? 'dư' : 'vượt'}{' '}
              {formatVND(Math.abs(summary.fixedSavings))}, đã {summary.fixedSavings > 0 ? 'cộng vào' : 'trừ khỏi'} chi
              linh hoạt.
            </p>
          )}
        </div>
      )}

      {items.length > 0 && (
        <div className="card">
          <h3 className="card-title">{balanceMode ? 'Khoản sắp chi' : 'Khoản theo tháng'}</h3>
          <ul className="budget-list">
            {items.map((item) => {
              // Paid in full or over: nothing is held any more, so there is nothing to confirm.
              const settled = item.estimate > 0 && item.actual >= item.estimate;
              const over = item.actual - item.estimate;
              const held = balanceMode ? item.estimate - item.actual : fixedAllowance(item);
              return (
                <li key={item.id} className="plan-item">
                  <IconBadge style={subcategoryIcon(item.id, parentCategoryId(data, item.id))} size={34} />
                  <div className="breakdown-main">
                    <div className="breakdown-top">
                      <span className="plan-label">{itemLabel(item.id)}</span>
                      <span className="breakdown-amount">{formatVND(item.actual)}</span>
                    </div>
                    <div className="plan-status">
                      <span className="muted">
                        {item.estimate > 0 ? `Ước ${formatVND(item.estimate)}` : 'Chưa ước lượng'}
                      </span>
                      {item.done ? (
                        <button
                          type="button"
                          className="done-toggle on"
                          aria-pressed="true"
                          disabled={periodOver}
                          onClick={() => toggleDone(item.id, false)}
                        >
                          <Check size={14} aria-hidden="true" /> Xong
                        </button>
                      ) : settled ? (
                        <span className={over > 0 ? 'status over' : 'status ok'}>
                          {over > 0 ? `Lố ${formatVND(over)}` : 'Đã trả đủ'}
                        </span>
                      ) : (
                        <>
                          <span className="muted">
                            {item.actual === 0 ? 'chưa trả' : 'còn giữ'} {item.actual > 0 && formatVND(held)}
                          </span>
                          <button
                            type="button"
                            className="done-toggle"
                            aria-pressed="false"
                            disabled={periodOver}
                            onClick={() => toggleDone(item.id, true)}
                          >
                            Xong
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {limits.length > 0 && (
        <div className="card">
          <h3 className="card-title">Hạn mức theo danh mục</h3>
          <ul className="budget-list">
            {limits.map((l) => (
              <li key={l.categoryId}>
                <IconBadge style={categoryIcon(l.categoryId)} size={34} />
                <div className="breakdown-main">
                  <div className="breakdown-top">
                    <span className="breakdown-label">{categoryLabel(data, l.categoryId)}</span>
                    <StatusLabel status={l.status} />
                  </div>
                  <Meter value={l.spent} max={l.limit} status={l.status} />
                  <div className="muted">
                    {formatVND(l.spent)} / {formatVND(l.limit)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <button type="button" className="block" onClick={() => setEditing(true)}>
        <Pencil size={16} aria-hidden="true" /> Chỉnh budget
      </button>
    </section>
  );
}
