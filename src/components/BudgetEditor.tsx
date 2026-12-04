import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { amountFromExpression } from '../amount';
import {
  dayWeighting,
  setBudgetMode,
  setBudgetTotal,
  setCategoryLimit,
  setDayWeighting,
  setFixedEstimate,
  setPeriodEstimate,
  setPeriodTotal,
  setWeeklyFlexible,
  trackedDays,
} from '../budget';
import { budgetGroupOf } from '../budgetGroups';
import { categoryLabel, EXPENSE_CATEGORIES, findCategory, parentCategoryId } from '../categories';
import { todayISO } from '../dates';
import { ValidationError } from '../errors';
import { formatVND } from '../format';
import { IconBadge, subcategoryIcon } from '../icons';
import { formatPeriod, type Period } from '../periods';
import type { AppData, BudgetSettings } from '../types';
import AmountInput from './AmountInput';
import InfoTip from './InfoTip';

interface Props {
  data: AppData;
  /** The period being viewed: one-period plans and totals apply to it. */
  period: Period;
  onSave: (data: AppData) => void;
  onCancel: () => void;
}

type Mode = BudgetSettings['mode'];

interface PlanRow {
  text: string;
  /** Only for the period being edited, not repeated. */
  once: boolean;
}

const MODES: { id: Mode; label: string }[] = [
  { id: 'balance', label: 'Tiền đang có' },
  { id: 'weekly', label: 'Theo tuần' },
  { id: 'period', label: 'Theo kỳ' },
];

/** Empty or 0 means "not set"; otherwise the keypad expression must be a valid amount. */
function parse(text: string): number | null {
  if (/^0*$/.test(text)) return 0;
  return amountFromExpression(text);
}

function fullLabel(data: AppData, id: string): string {
  const parentId = parentCategoryId(data, id);
  return parentId === id
    ? categoryLabel(data, id)
    : `${findCategory(parentId)?.label} · ${categoryLabel(data, id)}`;
}

function RowHead({ data, id, onRemove }: { data: AppData; id: string; onRemove: () => void }) {
  return (
    <div className="editor-row-head">
      <span className="sub-name">
        <IconBadge style={subcategoryIcon(id, parentCategoryId(data, id))} size={28} />
        {fullLabel(data, id)}
      </span>
      <button type="button" className="icon-button danger" aria-label="Bỏ" onClick={onRemove}>
        <Trash2 size={16} />
      </button>
    </div>
  );
}

function initialPlans(data: AppData, periodKey: string): Record<string, PlanRow> {
  const rows: Record<string, PlanRow> = {};
  for (const [id, amount] of Object.entries(data.budget.fixedEstimates)) {
    rows[id] = { text: String(amount), once: false };
  }
  for (const [id, amount] of Object.entries(data.budget.periodEstimates[periodKey] ?? {})) {
    rows[id] = { text: String(amount), once: true };
  }
  return rows;
}

function without<T>(record: Record<string, T>, id: string): Record<string, T> {
  const { [id]: _removed, ...rest } = record;
  return rest;
}

export default function BudgetEditor({ data, period, onSave, onCancel }: Props) {
  // Never set up before: start on "money on hand", the most concrete way to think about it.
  const neverSet =
    data.budget.mode === 'period' && data.budget.total === 0 && data.budget.weeklyFlexible === 0;
  const [mode, setMode] = useState<Mode>(neverSet ? 'balance' : data.budget.mode);

  const [weekly, setWeekly] = useState(data.budget.weeklyFlexible ? String(data.budget.weeklyFlexible) : '');
  const [total, setTotal] = useState(data.budget.total ? String(data.budget.total) : '');
  const ownTotal = data.budget.totalOverrides[period.key];
  const [useOwnTotal, setUseOwnTotal] = useState(ownTotal !== undefined);
  const [periodTotal, setPeriodTotalText] = useState(ownTotal ? String(ownTotal) : '');
  const [plans, setPlans] = useState<Record<string, PlanRow>>(() => initialPlans(data, period.key));
  const [limits, setLimits] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(data.budget.categoryLimits).map(([k, v]) => [k, String(v)])),
  );
  const [weighting, setWeighting] = useState(data.budget.dayWeighting);
  const [weekendPercent, setWeekendPercent] = useState(String(Math.round(data.budget.weekendShare * 100)));
  const [error, setError] = useState<string | null>(null);

  const weeklyValue = parse(weekly);
  const totalValue = parse(total);
  const days = trackedDays(data, period);
  const learned = dayWeighting({ ...data, budget: { ...data.budget, dayWeighting: 'auto' } }, todayISO());

  // Fixed-group categories first, so rent and bills are easy to find.
  const planCandidates = [
    ...EXPENSE_CATEGORIES.map((c) => c.id),
    ...data.subcategories
      .filter((s) => !s.hidden && EXPENSE_CATEGORIES.some((c) => c.id === s.parentId))
      .map((s) => s.id),
  ]
    .filter((id) => !(id in plans))
    .sort((a, b) => {
      const fixedA = budgetGroupOf(data, a) === 'fixed' ? 0 : 1;
      const fixedB = budgetGroupOf(data, b) === 'fixed' ? 0 : 1;
      return fixedA - fixedB || fullLabel(data, a).localeCompare(fullLabel(data, b), 'vi');
    });
  const limitCandidates = EXPENSE_CATEGORIES.filter((c) => !(c.id in limits));
  const planSum = Object.values(plans).reduce((sum, p) => sum + (parse(p.text) ?? 0), 0);

  function save() {
    try {
      let next = setBudgetMode(data, mode);
      if (mode === 'weekly') next = setWeeklyFlexible(next, weeklyValue ?? Number.NaN);
      if (mode === 'period') {
        next = setBudgetTotal(next, totalValue ?? Number.NaN);
        next = setPeriodTotal(next, period.key, useOwnTotal ? (parse(periodTotal) ?? Number.NaN) : null);
      }
      if (mode === 'balance') {
        const percent = Number(weekendPercent);
        next = setDayWeighting(next, weighting, Number.isFinite(percent) ? percent / 100 : Number.NaN);
      }
      for (const id of Object.keys(data.budget.fixedEstimates)) next = setFixedEstimate(next, id, null);
      for (const id of Object.keys(data.budget.periodEstimates[period.key] ?? {})) {
        next = setPeriodEstimate(next, period.key, id, null);
      }
      for (const [id, row] of Object.entries(plans)) {
        const amount = parse(row.text) ?? Number.NaN;
        next = row.once
          ? setPeriodEstimate(next, period.key, id, amount)
          : setFixedEstimate(next, id, amount);
      }
      for (const id of Object.keys(data.budget.categoryLimits)) next = setCategoryLimit(next, id, null);
      for (const [id, text] of Object.entries(limits)) {
        next = setCategoryLimit(next, id, parse(text) ?? Number.NaN);
      }
      onSave(next);
    } catch (e) {
      if (e instanceof ValidationError) setError(e.message);
      else throw e;
    }
  }

  return (
    <div className="budget-editor">
      <div className="card form">
        <h2 className="card-title">
          Cách tính budget
          <InfoTip>
            Theo tiền đang có: lấy tiền trong các tài khoản dùng để chi tiêu, trừ các khoản sắp chi, rồi
            chia cho các tuần còn lại tới ngày lương. Tiêu không hết thì tuần sau tự nhiều hơn, tiêu lố
            thì tự ít đi. Theo tuần: tự đặt số tiền tiêu mỗi tuần. Theo kỳ lương: tự đặt tổng cả kỳ.
          </InfoTip>
        </h2>
        <div className="segmented three" role="group" aria-label="Cách tính budget">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className={mode === m.id ? 'active' : ''}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode === 'balance' && (
          <>
            <label>
              Tuần lẻ (không đủ 7 ngày) chia thế nào
              <select value={weighting} onChange={(e) => setWeighting(e.target.value as typeof weighting)}>
                <option value="auto">Tự học theo thói quen của bạn</option>
                <option value="equal">Chia đều theo số ngày</option>
                <option value="custom">Tự đặt tỉ lệ cuối tuần</option>
              </select>
            </label>
            {weighting === 'auto' && (
              <p className="muted form-note">
                {learned.source === 'learned'
                  ? `Theo ${learned.weeks} tuần gần nhất, T7 + CN chiếm khoảng ${Math.round(learned.weekendShare * 100)}% tiền tiêu mỗi tuần.`
                  : `Cần ít nhất 3 tuần ghi chép để học (đang có ${learned.weeks}). Tạm thời chia đều theo ngày.`}
              </p>
            )}
            {weighting === 'custom' && (
              <label>
                T7 + CN chiếm bao nhiêu % tiền tiêu mỗi tuần
                <select value={weekendPercent} onChange={(e) => setWeekendPercent(e.target.value)}>
                  {[30, 40, 50, 55, 60, 65, 70, 75, 80].map((p) => (
                    <option key={p} value={p}>
                      {p}%
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}

        {mode === 'weekly' && (
          <>
            <AmountInput label="Chi linh hoạt mỗi tuần" value={weekly} onChange={setWeekly} allowZero />
            <p className="muted">
              Tiền tiêu hằng ngày, không gồm các khoản theo tháng bên dưới.
              {weeklyValue !== null && weeklyValue > 0 && (
                <>
                  {' '}
                  Kỳ {formatPeriod(period)} ({days} ngày đang theo dõi) ≈{' '}
                  <strong>{formatVND(Math.round((weeklyValue * days) / 7))}</strong>.
                </>
              )}
            </p>
          </>
        )}

        {mode === 'period' && (
          <>
            <AmountInput label="Tổng dự tính chi mỗi kỳ" value={total} onChange={setTotal} allowZero />
            <p className="muted">
              Gồm khoản theo tháng và chi linh hoạt. Không gồm du lịch hay tiết kiệm.
            </p>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={useOwnTotal}
                onChange={(e) => setUseOwnTotal(e.target.checked)}
              />
              Riêng kỳ {formatPeriod(period)} dùng số khác
            </label>
            {useOwnTotal && (
              <AmountInput
                label="Tổng cho riêng kỳ này"
                value={periodTotal}
                onChange={setPeriodTotalText}
                allowZero
              />
            )}
          </>
        )}
      </div>

      <div className="card form">
        <h2 className="card-title">
          {mode === 'balance' ? 'Khoản sắp chi trước kỳ lương' : 'Khoản theo tháng'}
          <InfoTip>
            Tiền nhà, hoá đơn, du lịch, món đồ định mua… với số ước. Tiêu vào danh mục nào có ở đây thì
            trừ vào khoản đó, không trừ tiền tuần. Trả xong bấm "Xong" ở trang Budget: dư thì cộng lại, lố
            thì trừ bớt. Tick "Chỉ kỳ này" cho khoản không lặp lại hằng tháng.
          </InfoTip>
        </h2>
        <ul className="editor-list">
          {Object.entries(plans).map(([id, row]) => (
            <li key={id} className="editor-row">
              <RowHead data={data} id={id} onRemove={() => setPlans((p) => without(p, id))} />
              <AmountInput
                label={fullLabel(data, id)}
                hideLabel
                value={row.text}
                onChange={(text) => setPlans((p) => ({ ...p, [id]: { ...p[id], text } }))}
                allowZero
              />
              <label className="checkbox small">
                <input
                  type="checkbox"
                  checked={row.once}
                  onChange={(e) =>
                    setPlans((p) => ({ ...p, [id]: { ...p[id], once: e.target.checked } }))
                  }
                />
                Chỉ kỳ {formatPeriod(period)}
              </label>
            </li>
          ))}
        </ul>
        <label className="add-select">
          <Plus size={16} aria-hidden="true" />
          <select
            value=""
            onChange={(e) =>
              e.target.value &&
              setPlans((p) => ({ ...p, [e.target.value]: { text: '', once: false } }))
            }
          >
            <option value="">Thêm khoản…</option>
            {planCandidates.map((id) => (
              <option key={id} value={id}>
                {fullLabel(data, id)}
              </option>
            ))}
          </select>
        </label>
        {planSum > 0 && (
          <p className={`muted ${mode === 'period' && totalValue !== null && planSum > totalValue ? 'text-danger' : ''}`}>
            Tổng các khoản: {formatVND(planSum)}
            {mode === 'period' && totalValue !== null && totalValue > 0 && (
              <>, còn {formatVND(totalValue - planSum)} cho chi linh hoạt</>
            )}
            .
          </p>
        )}
      </div>

      <div className="card form">
        <h2 className="card-title">
          Hạn mức theo danh mục (tuỳ chọn)
          <InfoTip>Chỉ để cảnh báo khi tiêu nhiều ở một mục (80% và 100%), không tách tiền riêng.</InfoTip>
        </h2>
        <ul className="editor-list">
          {Object.entries(limits).map(([id, value]) => (
            <li key={id} className="editor-row">
              <RowHead data={data} id={id} onRemove={() => setLimits((l) => without(l, id))} />
              <AmountInput
                label={`Hạn mức ${fullLabel(data, id)}`}
                hideLabel
                value={value}
                onChange={(v) => setLimits((l) => ({ ...l, [id]: v }))}
                allowZero
              />
            </li>
          ))}
        </ul>
        <label className="add-select">
          <Plus size={16} aria-hidden="true" />
          <select
            value=""
            onChange={(e) => e.target.value && setLimits((v) => ({ ...v, [e.target.value]: '' }))}
          >
            <option value="">Thêm hạn mức…</option>
            {limitCandidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className="message error">{error}</p>}
      <div className="row-actions sticky-actions">
        <button type="button" className="primary" onClick={save}>
          Lưu budget
        </button>
        <button type="button" onClick={onCancel}>
          Huỷ
        </button>
      </div>
    </div>
  );
}
