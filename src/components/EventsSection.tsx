import { CheckCircle2, Pencil, Plane, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { amountFromExpression } from '../amount';
import { limitStatus } from '../budget';
import { categoryLabel } from '../categories';
import { todayISO } from '../dates';
import { ValidationError } from '../errors';
import { addEvent, eventSummary, removeEvent, setEventClosed, updateEvent, type EventInput } from '../events';
import { formatVND } from '../format';
import { categoryIcon, IconBadge } from '../icons';
import type { AppData, SpendingEvent } from '../types';
import AmountInput from './AmountInput';
import { useDialogs } from './Dialogs';
import InfoTip from './InfoTip';
import OptionalDate from './OptionalDate';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
}

function ddmm(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}`;
}

function EventForm({
  initial,
  onSave,
  onCancel,
}: {
  initial?: SpendingEvent;
  onSave: (input: EventInput) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [startDate, setStartDate] = useState(initial?.startDate ?? todayISO());
  const [endDate, setEndDate] = useState(initial?.endDate ?? '');
  const [budgetText, setBudgetText] = useState(initial?.budget ? String(initial.budget) : '');
  const budget = /^0*$/.test(budgetText) ? 0 : amountFromExpression(budgetText);
  return (
    <form
      className="card form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSave({ name, startDate, endDate: endDate || undefined, budget: budget === null ? Number.NaN : budget || undefined });
      }}
    >
      <input aria-label="Tên sự kiện" placeholder="Ví dụ: Đà Lạt 12/2026, Tết, Đám cưới Nam" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="two-cols">
        <label>
          Từ ngày
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <OptionalDate label="Đến ngày" value={endDate} onChange={setEndDate} />
      </div>
      <AmountInput label="Budget cho sự kiện (không bắt buộc)" value={budgetText} onChange={setBudgetText} allowZero />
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

/** Trips and occasions: total spent (vs their own budget) and where it went. */
export default function EventsSection({ data, onChange }: Props) {
  const { confirm, toast } = useDialogs();
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  function apply(change: () => AppData, message?: string) {
    try {
      onChange(change());
      setEditing(null);
      if (message) toast(message);
    } catch (e) {
      if (e instanceof ValidationError) toast(e.message);
      else throw e;
    }
  }

  const events = [...data.events].sort(
    (a, b) => Number(!!a.closed) - Number(!!b.closed) || (a.startDate < b.startDate ? 1 : -1),
  );
  const current = data.events.find((e) => e.id === editing);

  return (
    <section>
      <h2>
        Sự kiện / chuyến đi
        <InfoTip>
          Trong thời gian sự kiện diễn ra, khoản chi mới tự được gắn vào sự kiện (bỏ gắn được trong form).
          Sự kiện chỉ để theo dõi tổng; chi tiêu vẫn tính vào danh mục và budget như bình thường.
        </InfoTip>
      </h2>

      {editing === 'new' && <EventForm onSave={(input) => apply(() => addEvent(data, input), `Đã thêm "${input.name.trim()}"`)} onCancel={() => setEditing(null)} />}
      {current && (
        <EventForm initial={current} onSave={(input) => apply(() => updateEvent(data, current.id, input))} onCancel={() => setEditing(null)} />
      )}

      {events.length > 0 && editing === null && (
        <ul className="list">
          {events.map((ev) => {
            const s = eventSummary(data, ev);
            const open = openId === ev.id;
            const status = ev.budget ? limitStatus(s.spent, ev.budget) : 'ok';
            return (
              <li key={ev.id} className={open ? 'expanded' : ''}>
                <button type="button" className="list-row row-button" onClick={() => setOpenId(open ? null : ev.id)}>
                  <IconBadge style={{ Icon: Plane, color: ev.closed ? '#95a5a6' : '#0097e6' }} />
                  <div className="row-main">
                    <div className="row-head">
                      <span>{ev.name}</span>
                      <div className={`amount ${status === 'over' ? 'negative' : ''}`}>{formatVND(s.spent)}</div>
                    </div>
                    <div className="muted wrap">
                      {ddmm(ev.startDate)}
                      {ev.endDate && ` – ${ddmm(ev.endDate)}`}
                      {ev.closed ? ' · đã kết thúc' : ''}
                      {ev.budget ? ` · budget ${formatVND(ev.budget)}` : ''}
                    </div>
                    {ev.budget ? (
                      <span className={`meter status-meter ${status} card-meter`} aria-hidden="true">
                        <span style={{ width: `${Math.min(s.spent / ev.budget, 1) * 100}%` }} />
                      </span>
                    ) : null}
                  </div>
                </button>
                {open && (
                  <div className="row-menu event-detail">
                    {s.byCategory.length === 0 ? (
                      <p className="muted">Chưa có khoản chi nào gắn với sự kiện này.</p>
                    ) : (
                      <ul className="event-breakdown">
                        {s.byCategory.map((c) => (
                          <li key={c.categoryId}>
                            <IconBadge style={categoryIcon(c.categoryId)} size={24} />
                            <span className="event-cat">{categoryLabel(data, c.categoryId)}</span>
                            <strong>{formatVND(c.amount)}</strong>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="row-actions wrap-actions">
                      <button type="button" onClick={() => setEditing(ev.id)}>
                        <Pencil size={16} aria-hidden="true" /> Sửa
                      </button>
                      <button type="button" onClick={() => apply(() => setEventClosed(data, ev.id, !ev.closed))}>
                        {ev.closed ? <RotateCcw size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
                        {ev.closed ? 'Mở lại' : 'Kết thúc'}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        onClick={async () => {
                          const ok = await confirm({
                            title: `Xoá "${ev.name}"?`,
                            message: 'Các khoản chi vẫn giữ nguyên, chỉ bỏ gắn sự kiện.',
                            confirmLabel: 'Xoá sự kiện',
                            destructive: true,
                          });
                          if (ok) apply(() => removeEvent(data, ev.id), `Đã xoá "${ev.name}"`);
                        }}
                      >
                        <Trash2 size={16} aria-hidden="true" /> Xoá
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editing === null && (
        <button type="button" className="block ghost" onClick={() => setEditing('new')}>
          <Plus size={18} aria-hidden="true" /> Thêm sự kiện
        </button>
      )}
    </section>
  );
}
