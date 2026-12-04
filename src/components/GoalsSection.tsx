import { CheckCircle2, Pencil, Plus, RotateCcw, Target, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { amountFromExpression } from '../amount';
import { todayISO } from '../dates';
import { ValidationError } from '../errors';
import { formatVND } from '../format';
import { addGoal, addToGoal, goalProgress, removeGoal, setGoalDone, updateGoal, type GoalInput } from '../goals';
import { IconBadge } from '../icons';
import { isCredit } from '../sources';
import type { TransactionInput } from '../transactions';
import type { AppData, SavingsGoal } from '../types';
import AmountInput from './AmountInput';
import { useDialogs } from './Dialogs';
import InfoTip from './InfoTip';
import OptionalDate from './OptionalDate';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
  onStartTransaction: (input: TransactionInput) => void;
}

function mmyyyy(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function goalAccounts(data: AppData) {
  return data.sources.filter((s) => !s.archived && s.kind !== 'person' && !isCredit(s.kind));
}

function GoalForm({
  data,
  initial,
  onSave,
  onCancel,
}: {
  data: AppData;
  initial?: SavingsGoal;
  onSave: (input: GoalInput) => void;
  onCancel: () => void;
}) {
  const accounts = goalAccounts(data);
  const [name, setName] = useState(initial?.name ?? '');
  const [targetText, setTargetText] = useState(initial ? String(initial.target) : '');
  const [deadline, setDeadline] = useState(initial?.deadline ?? '');
  const [sourceId, setSourceId] = useState(
    initial ? (initial.sourceId ?? '') : (accounts.find((s) => s.kind === 'savings')?.id ?? ''),
  );
  const [savedText, setSavedText] = useState(initial?.saved ? String(initial.saved) : '');
  const target = amountFromExpression(targetText);
  const saved = /^0*$/.test(savedText) ? 0 : amountFromExpression(savedText);
  return (
    <form
      className="card form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSave({
          name,
          target: target ?? Number.NaN,
          deadline: deadline || undefined,
          sourceId: sourceId || undefined,
          saved: saved ?? Number.NaN,
        });
      }}
    >
      <input aria-label="Tên mục tiêu" placeholder="Ví dụ: Laptop mới, Quỹ khẩn cấp, Du lịch Nhật" value={name} onChange={(e) => setName(e.target.value)} />
      <AmountInput label="Số tiền cần" value={targetText} onChange={setTargetText} />
      <OptionalDate label="Hạn (không bắt buộc)" value={deadline} onChange={setDeadline} />
      <label>
        Tiền để ở
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
          <option value="">Không gắn tài khoản (tự cập nhật)</option>
          {accounts.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {sourceId ? (
        <p className="muted">Tiến độ theo số dư của tài khoản này. Nên dùng một tài khoản riêng cho mục tiêu.</p>
      ) : (
        <AmountInput label="Đã có" value={savedText} onChange={setSavedText} allowZero />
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

/** Things to save up for: progress and how much to set aside each payday. */
export default function GoalsSection({ data, onChange, onStartTransaction }: Props) {
  const { confirm, toast } = useDialogs();
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [addText, setAddText] = useState('');
  const today = todayISO();
  const ownAccount = data.sources.find((s) => !s.archived && s.kind === 'bank');

  function apply(change: () => AppData, message?: string): boolean {
    try {
      onChange(change());
      setEditing(null);
      if (message) toast(message);
      return true;
    } catch (e) {
      if (e instanceof ValidationError) toast(e.message);
      else throw e;
      return false;
    }
  }

  const goals = [...data.goals].sort((a, b) => Number(!!a.done) - Number(!!b.done));
  const current = data.goals.find((g) => g.id === editing);

  return (
    <section>
      <h2>
        Mục tiêu tiết kiệm
        <InfoTip>
          Gắn mục tiêu với một tài khoản (ví dụ tài khoản tiết kiệm) để tiến độ tự theo số dư. Có hạn thì app
          chia số còn thiếu cho các kỳ lương còn lại.
        </InfoTip>
      </h2>

      {editing === 'new' && (
        <GoalForm data={data} onSave={(input) => apply(() => addGoal(data, input), `Đã thêm "${input.name.trim()}"`)} onCancel={() => setEditing(null)} />
      )}
      {current && (
        <GoalForm data={data} initial={current} onSave={(input) => apply(() => updateGoal(data, current.id, input))} onCancel={() => setEditing(null)} />
      )}

      {goals.length > 0 && editing === null && (
        <ul className="list">
          {goals.map((g) => {
            const p = goalProgress(data, g, today);
            const open = openId === g.id;
            const reached = p.remaining === 0;
            const account = data.sources.find((s) => s.id === g.sourceId);
            return (
              <li key={g.id} className={open ? 'expanded' : ''}>
                <button
                  type="button"
                  className="list-row row-button"
                  onClick={() => {
                    setOpenId(open ? null : g.id);
                    setAddText('');
                  }}
                >
                  <IconBadge style={{ Icon: Target, color: g.done ? '#95a5a6' : '#e17055' }} />
                  <div className="row-main">
                    <div className="row-head">
                      <span>{g.name}</span>
                      <div className="amount">{Math.round(p.ratio * 100)}%</div>
                    </div>
                    <div className="muted wrap">
                      {formatVND(p.current)} / {formatVND(g.target)}
                      {g.deadline && ` · hạn ${mmyyyy(g.deadline)}`}
                    </div>
                    <span className={`meter status-meter ${reached ? 'ok' : 'warning'} card-meter`} aria-hidden="true">
                      <span style={{ width: `${p.ratio * 100}%` }} />
                    </span>
                    {!g.done && (
                      <div className={`card-line ${reached ? 'text-good' : 'muted'}`}>
                        {reached
                          ? 'Đã đủ tiền 🎉'
                          : p.perPayday !== null
                            ? p.paydaysLeft === 0
                              ? `Còn thiếu ${formatVND(p.remaining)}, không còn kỳ lương nào trước hạn`
                              : `Mỗi kỳ lương để dành ${formatVND(p.perPayday)} (${p.paydaysLeft} kỳ)`
                            : `Còn thiếu ${formatVND(p.remaining)}`}
                      </div>
                    )}
                  </div>
                </button>
                {open && (
                  <div className="row-menu event-detail">
                    {!g.done && !reached && account && (
                      <button
                        type="button"
                        className="primary"
                        onClick={() =>
                          onStartTransaction({
                            type: 'transfer',
                            amount: Math.min(p.perPayday ?? 0, p.remaining),
                            date: today,
                            categoryId: '',
                            sourceId: ownAccount?.id ?? '',
                            toSourceId: account.id,
                            note: g.name,
                          })
                        }
                      >
                        <Plus size={16} aria-hidden="true" /> Chuyển vào {account.name}
                      </button>
                    )}
                    {!g.done && !account && (
                      <form
                        className="inline-form goal-add"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const amount = amountFromExpression(addText);
                          if (amount && apply(() => addToGoal(data, g.id, amount), `Đã thêm ${formatVND(amount)}`)) setAddText('');
                        }}
                      >
                        <AmountInput label="Thêm vào" hideLabel value={addText} onChange={setAddText} />
                        <button type="submit" className="primary" disabled={!addText}>
                          Thêm
                        </button>
                      </form>
                    )}
                    <div className="row-actions wrap-actions">
                      <button type="button" onClick={() => setEditing(g.id)}>
                        <Pencil size={16} aria-hidden="true" /> Sửa
                      </button>
                      <button type="button" onClick={() => apply(() => setGoalDone(data, g.id, !g.done))}>
                        {g.done ? <RotateCcw size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
                        {g.done ? 'Mở lại' : 'Hoàn thành'}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        onClick={async () => {
                          const ok = await confirm({
                            title: `Xoá "${g.name}"?`,
                            message: 'Chỉ xoá mục tiêu, tiền và giao dịch không đổi.',
                            confirmLabel: 'Xoá mục tiêu',
                            destructive: true,
                          });
                          if (ok) apply(() => removeGoal(data, g.id), `Đã xoá "${g.name}"`);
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
          <Target size={18} aria-hidden="true" /> Thêm mục tiêu
        </button>
      )}
    </section>
  );
}
