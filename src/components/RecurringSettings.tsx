import { Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { amountFromExpression } from '../amount';
import { categoriesFor, categoryLabel, parentCategoryId } from '../categories';
import { todayISO } from '../dates';
import { ValidationError } from '../errors';
import { formatVND } from '../format';
import { categoryIcon, IconBadge, subcategoryIcon, TRANSFER_ICON } from '../icons';
import {
  addRule,
  describeSchedule,
  nextOccurrence,
  removeRule,
  setRulePaused,
  updateRule,
  type RuleInput,
} from '../recurring';
import { activeSources } from '../sources';
import type { AppData, RecurrenceSchedule, RecurringRule, TransactionType } from '../types';
import AmountInput from './AmountInput';
import { useDialogs } from './Dialogs';
import InfoTip from './InfoTip';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
}

const TYPES: { id: TransactionType; label: string }[] = [
  { id: 'expense', label: 'Khoản chi' },
  { id: 'income', label: 'Khoản thu' },
  { id: 'transfer', label: 'Chuyển tiền' },
];
const WEEKDAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const EVERY = [
  { months: 1, label: 'Hằng tháng' },
  { months: 2, label: 'Mỗi 2 tháng' },
  { months: 3, label: 'Mỗi 3 tháng' },
  { months: 6, label: 'Mỗi 6 tháng' },
];
/** Yearly is stored as every 12 months from the start date. */
type RepeatChoice = RecurrenceSchedule['kind'] | 'yearly';

function ddmmyyyy(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Form for one recurring item (also opened from the budget page). */
export function RuleEditor({
  data,
  initial,
  onSave,
  onCancel,
}: {
  data: AppData;
  initial?: RecurringRule;
  onSave: (input: RuleInput) => boolean;
  onCancel: () => void;
}) {
  const allSources = activeSources(data);
  const [type, setType] = useState<TransactionType>(initial?.type ?? 'expense');
  // Debt books only for transfers (e.g. paying someone back every month).
  const sources = allSources.filter((s) => type === 'transfer' || s.kind !== 'person');
  const [label, setLabel] = useState(initial?.label ?? '');
  const [amountText, setAmountText] = useState(initial ? String(initial.amount) : '');
  const [estimated, setEstimated] = useState(initial?.estimated ?? false);
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const [sourceId, setSourceId] = useState(initial?.sourceId ?? allSources[0]?.id ?? '');
  const [toSourceId, setToSourceId] = useState(initial?.toSourceId ?? '');
  const [kind, setKind] = useState<RepeatChoice>(
    initial?.schedule.kind === 'monthly' && initial.schedule.everyMonths === 12
      ? 'yearly'
      : (initial?.schedule.kind ?? 'monthly'),
  );
  const [day, setDay] = useState(initial?.schedule.kind === 'monthly' ? initial.schedule.day : Number(todayISO().slice(8)));
  const [everyMonths, setEveryMonths] = useState(
    initial?.schedule.kind === 'monthly' ? initial.schedule.everyMonths : 1,
  );
  const [weekday, setWeekday] = useState(initial?.schedule.kind === 'weekly' ? initial.schedule.weekday : 1);
  const [startDate, setStartDate] = useState(initial?.startDate ?? todayISO());
  const amount = amountFromExpression(amountText);

  const categoryOptions = categoriesFor(type).flatMap((c) => [
    { id: c.id, label: c.label },
    ...data.subcategories
      .filter((s) => s.parentId === c.id && !s.hidden)
      .map((s) => ({ id: s.id, label: `${c.label} · ${s.label}` })),
  ]);

  function submit(event: FormEvent) {
    event.preventDefault();
    onSave({
      type,
      label,
      amount: amount ?? 0,
      estimated,
      categoryId: type === 'transfer' ? '' : categoryId,
      sourceId,
      ...(type === 'transfer' ? { toSourceId } : {}),
      note: initial?.note ?? '',
      schedule:
        kind === 'weekly'
          ? { kind, weekday }
          : kind === 'yearly'
            ? { kind: 'monthly', day: Number(startDate.slice(8)), everyMonths: 12 }
            : { kind, day, everyMonths },
      startDate,
    });
  }

  return (
    <form className="card form" onSubmit={submit}>
      <div className="segmented three" role="group" aria-label="Loại">
        {TYPES.map((t) => (
          <button
            key={t.id}
            type="button"
            className={type === t.id ? 'active' : ''}
            onClick={() => {
              setType(t.id);
              setCategoryId('');
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <label>
        Tên (không bắt buộc)
        <input value={label} placeholder="Ví dụ: Tiền nhà, Netflix, Internet" onChange={(e) => setLabel(e.target.value)} />
      </label>
      <AmountInput label={estimated ? 'Số tiền ước lượng' : 'Số tiền'} value={amountText} onChange={setAmountText} />
      <label className="checkbox">
        <input type="checkbox" checked={estimated} onChange={(e) => setEstimated(e.target.checked)} />
        Số tiền thay đổi mỗi lần (điện, nước…)
        <InfoTip>Tới ngày, app hỏi số tiền thật thay vì ghi luôn. Budget tạm giữ theo số ước lượng.</InfoTip>
      </label>
      {type !== 'transfer' && (
        <label>
          Danh mục
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Chọn danh mục</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {type === 'income' ? 'Vào tài khoản' : type === 'transfer' ? 'Từ tài khoản' : 'Trả bằng'}
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {type === 'transfer' && (
        <label>
          Đến tài khoản
          <select value={toSourceId} onChange={(e) => setToSourceId(e.target.value)}>
            <option value="">Chọn tài khoản</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Lặp lại
        <select
          value={kind}
          onChange={(e) => {
            const next = e.target.value as RepeatChoice;
            setKind(next);
            if (next === 'monthly' && everyMonths === 12) setEveryMonths(1);
          }}
        >
          <option value="monthly">Theo tháng</option>
          <option value="weekly">Theo tuần</option>
          <option value="yearly">Theo năm</option>
        </select>
      </label>
      {kind === 'yearly' ? (
        <label>
          Vào ngày (mỗi năm, tính từ lần này)
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
      ) : kind === 'monthly' ? (
        <div className="two-cols">
          <label>
            Vào ngày
            <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  Ngày {d}
                </option>
              ))}
            </select>
          </label>
          <label>
            Chu kỳ
            <select value={everyMonths} onChange={(e) => setEveryMonths(Number(e.target.value))}>
              {EVERY.map((o) => (
                <option key={o.months} value={o.months}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <label>
          Vào
          <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
            {WEEKDAYS.map((w, i) => (
              <option key={w} value={i}>
                {w}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind !== 'yearly' && (
        <label>
          Bắt đầu từ ngày
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
      )}
      <div className="row-actions">
        <button type="submit" className="primary">
          Lưu
        </button>
        <button type="button" onClick={onCancel}>
          Huỷ
        </button>
      </div>
    </form>
  );
}

export default function RecurringSettings({ data, onChange }: Props) {
  const { confirm, toast } = useDialogs();
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const today = todayISO();

  function save(change: () => AppData): boolean {
    try {
      onChange(change());
      setEditing(null);
      return true;
    } catch (e) {
      if (e instanceof ValidationError) toast(e.message);
      else throw e;
      return false;
    }
  }

  async function remove(r: RecurringRule) {
    const ok = await confirm({
      title: `Xoá "${r.label}"?`,
      message: 'Các giao dịch đã ghi từ khoản này vẫn được giữ lại.',
      confirmLabel: 'Xoá khoản định kỳ',
      destructive: true,
    });
    if (ok) save(() => removeRule(data, r.id));
  }

  if (editing === 'new') {
    return <RuleEditor data={data} onSave={(input) => save(() => addRule(data, input))} onCancel={() => setEditing(null)} />;
  }
  const current = data.recurring.find((r) => r.id === editing);
  if (current) {
    return (
      <RuleEditor
        data={data}
        initial={current}
        onSave={(input) => save(() => updateRule(data, current.id, input))}
        onCancel={() => setEditing(null)}
      />
    );
  }

  return (
    <>
      <div className="card form">
        <p className="muted">
          Tiền nhà, hoá đơn, Netflix, lương… Tới ngày, tab Giao dịch hiện "Định kỳ đến hạn" để ghi bằng 1
          chạm hoặc bỏ qua.
          <InfoTip>
            Ở budget "Tiền đang có", các khoản chi định kỳ sẽ tới hạn trước ngày lương được tự giữ tiền,
            không cần nhập vào Khoản sắp chi (trừ khi danh mục đó đã có ở Khoản sắp chi). Cũng có thể tạo
            từ một giao dịch: mở giao dịch → "Lặp lại hằng tháng".
          </InfoTip>
        </p>
        <button type="button" className="primary" onClick={() => setEditing('new')}>
          <Plus size={16} aria-hidden="true" /> Thêm khoản định kỳ
        </button>
      </div>

      {data.recurring.length > 0 && (
        <ul className="list" style={{ marginTop: 16 }}>
          {data.recurring.map((r) => {
            const parent = parentCategoryId(data, r.categoryId);
            const icon =
              r.type === 'transfer'
                ? TRANSFER_ICON
                : parent === r.categoryId
                  ? categoryIcon(parent)
                  : subcategoryIcon(r.categoryId, parent);
            const next = nextOccurrence(r, today);
            return (
              <li key={r.id} className="list-row">
                <IconBadge style={icon} size={32} />
                <div className="row-main">
                  <div>
                    {r.label}
                    {r.paused && <span className="pending-tag">tạm dừng</span>}
                  </div>
                  <div className="muted wrap">
                    {r.estimated ? '~' : ''}
                    {formatVND(r.amount)} · {describeSchedule(r.schedule, r.startDate)}
                    {r.type !== 'transfer' && r.label !== categoryLabel(data, r.categoryId) && ` · ${categoryLabel(data, r.categoryId)}`}
                  </div>
                  {!r.paused && next && <div className="muted wrap">Lần tới: {ddmmyyyy(next)}</div>}
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={r.paused ? `Tiếp tục ${r.label}` : `Tạm dừng ${r.label}`}
                    onClick={() => save(() => setRulePaused(data, r.id, !r.paused))}
                  >
                    {r.paused ? <Play size={16} /> : <Pause size={16} />}
                  </button>
                  <button type="button" className="icon-button" aria-label={`Sửa ${r.label}`} onClick={() => setEditing(r.id)}>
                    <Pencil size={16} />
                  </button>
                  <button type="button" className="icon-button danger" aria-label={`Xoá ${r.label}`} onClick={() => remove(r)}>
                    <Trash2 size={16} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
