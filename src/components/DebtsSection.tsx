import { CalendarDays, Check, Eraser, HandCoins, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { amountFromExpression } from '../amount';
import { accountBalances } from '../balances';
import { todayISO } from '../dates';
import {
  addPerson,
  debtTotals,
  deletePerson,
  forgiveDebt,
  people,
  personTransactionCount,
  setPersonDue,
  updatePerson,
} from '../debts';
import { ValidationError } from '../errors';
import { formatVND } from '../format';
import { IconBadge, sourceKindIcon } from '../icons';
import { removeSource, restoreSource } from '../sources';
import type { TransactionInput } from '../transactions';
import type { AppData, Source } from '../types';
import AmountInput from './AmountInput';
import { useDialogs } from './Dialogs';
import InfoTip from './InfoTip';
import OptionalDate from './OptionalDate';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
  /** Opens the transaction form (on the Giao dịch tab) prefilled. */
  onStartTransaction: (input: TransactionInput) => void;
}

function ddmm(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}`;
}

function PersonForm({
  initial,
  onSave,
  onCancel,
}: {
  /** Editing an existing book: no due date here (it has its own button). */
  initial?: Source;
  onSave: (name: string, owed: number, dueDate?: string) => boolean;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [theyOwe, setTheyOwe] = useState((initial?.openingBalance ?? 0) >= 0);
  const [text, setText] = useState(initial?.openingBalance ? String(Math.abs(initial.openingBalance)) : '');
  const [due, setDue] = useState('');
  const amount = /^0*$/.test(text) ? 0 : amountFromExpression(text);
  return (
    <form
      className="card form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (amount === null) return;
        onSave(name, theyOwe ? amount : -amount, due || undefined);
      }}
    >
      <input aria-label="Tên" placeholder="Tên, ví dụ Nam, chị Lan" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="segmented" role="group" aria-label="Ai nợ ai">
        <button type="button" className={theyOwe ? 'active' : ''} onClick={() => setTheyOwe(true)}>
          Họ nợ bạn
        </button>
        <button type="button" className={!theyOwe ? 'active' : ''} onClick={() => setTheyOwe(false)}>
          Bạn nợ họ
        </button>
      </div>
      <AmountInput label="Số tiền đang nợ từ trước (để trống nếu chưa có)" value={text} onChange={setText} allowZero />
      {initial ? (
        <p className="muted">Chỉ là khoản nợ có trước khi ghi vào app. Các lần cho vay, trả nợ sau đó sửa trong danh sách giao dịch.</p>
      ) : (
        <OptionalDate label="Hẹn trả ngày (không bắt buộc)" value={due} onChange={setDue} />
      )}
      <div className="row-actions">
        <button type="submit" className="primary">
          {initial ? 'Lưu' : 'Thêm'}
        </button>
        <button type="button" onClick={onCancel}>
          Huỷ
        </button>
      </div>
    </form>
  );
}

/** People you lend to or borrow from, with one-tap lend / borrow / settle actions. */
export default function DebtsSection({ data, onChange, onStartTransaction }: Props) {
  const { confirm, toast } = useDialogs();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [dueEditing, setDueEditing] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const balances = accountBalances(data);
  const { owedToYou, youOwe } = debtTotals(data);
  const list = people(data);
  const settled = people(data, true).filter((p) => p.archived);
  const today = todayISO();
  const ownAccount =
    data.sources.find((s) => !s.archived && s.kind === 'bank') ??
    data.sources.find((s) => !s.archived && s.kind !== 'person' && s.kind !== 'credit_card' && s.kind !== 'paylater');

  function apply(change: () => AppData, message?: string): boolean {
    try {
      onChange(change());
      if (message) toast(message);
      return true;
    } catch (e) {
      if (e instanceof ValidationError) toast(e.message);
      else throw e;
      return false;
    }
  }

  const start = (person: Source, toPerson: boolean, amount = 0, note = '') =>
    onStartTransaction({
      type: 'transfer',
      amount,
      date: today,
      categoryId: '',
      sourceId: toPerson ? (ownAccount?.id ?? '') : person.id,
      toSourceId: toPerson ? person.id : (ownAccount?.id ?? ''),
      note,
    });

  async function letGo(person: Source, balance: number) {
    const ok = await confirm({
      title: balance > 0 ? `Không đòi ${person.name} nữa?` : `${person.name} xoá nợ cho bạn?`,
      message:
        balance > 0
          ? `${formatVND(balance)} được ghi là khoản chi "Quà tặng" hôm nay (không tính vào tiền tiêu hằng ngày). Sổ về 0, không có tiền chuyển.`
          : `${formatVND(-balance)} được ghi là khoản thu "Được tặng" hôm nay. Sổ về 0, không có tiền chuyển.`,
      confirmLabel: 'Xoá nợ',
    });
    if (ok) apply(() => forgiveDebt(data, person.id, today), `Đã xoá nợ với ${person.name}`);
  }

  async function remove(person: Source) {
    const count = personTransactionCount(data, person.id);
    const ok = await confirm({
      title: `Xoá sổ ${person.name}?`,
      message:
        count > 0
          ? `Dùng khi thêm nhầm. Xoá luôn ${count} giao dịch với ${person.name} (cho vay, trả nợ…), số dư tài khoản của bạn tính lại như chưa từng có. Không hoàn tác được.`
          : 'Dùng khi thêm nhầm. Không hoàn tác được.',
      confirmLabel: 'Xoá sổ',
      destructive: true,
    });
    if (ok && apply(() => deletePerson(data, person.id), `Đã xoá sổ ${person.name}`)) setOpenId(null);
  }

  async function finish(person: Source) {
    const ok = await confirm({
      title: `Đóng sổ ${person.name}?`,
      message: 'Đã hết nợ. Sổ được ẩn đi, lịch sử vẫn giữ và có thể mở lại.',
      confirmLabel: 'Đóng sổ',
    });
    if (ok) apply(() => removeSource(data, person.id).data, `Đã đóng sổ ${person.name}`);
  }

  return (
    <section>
      <h2 className="section-head">
        <span>
          Nợ &amp; cho vay
          <InfoTip>
            Cho vay, đi vay, thu nợ, trả nợ đều là chuyển tiền với sổ của người đó, không tính là chi tiêu
            hay thu nhập. Cho vay làm "Có thể chi" giảm (tiền chưa về tay); đi vay không làm nó tăng (vì
            phải trả lại).
          </InfoTip>
        </span>
      </h2>
      {(owedToYou > 0 || youOwe > 0) && (
        <p className="muted debt-summary">
          Người khác nợ bạn <strong className="text-good">{formatVND(owedToYou)}</strong> · Bạn nợ{' '}
          <strong className={youOwe > 0 ? 'text-danger' : ''}>{formatVND(youOwe)}</strong>
        </p>
      )}

      {list.length > 0 && (
        <ul className="list">
          {list.map((p) => {
            const b = balances[p.id];
            const open = openId === p.id;
            const overdue = p.dueDate && b !== 0 && p.dueDate < today;
            if (editingId === p.id) {
              return (
                <li key={p.id}>
                  <PersonForm
                    initial={p}
                    onCancel={() => setEditingId(null)}
                    onSave={(name, owed) =>
                      apply(() => updatePerson(data, p.id, { name, owed }), 'Đã lưu') && (setEditingId(null), true)
                    }
                  />
                </li>
              );
            }
            return (
              <li key={p.id} className={open ? 'expanded' : ''}>
                <button type="button" className="list-row row-button" onClick={() => setOpenId(open ? null : p.id)}>
                  <IconBadge style={sourceKindIcon('person')} />
                  <div className="row-main">
                    <div>{p.name}</div>
                    <div className={`card-line ${overdue ? 'text-danger' : 'muted'}`}>
                      {b > 0 ? 'Nợ bạn' : b < 0 ? 'Bạn nợ' : 'Hết nợ'}
                      {p.dueDate && b !== 0 && ` · hẹn trả ${ddmm(p.dueDate)}${overdue ? ' (quá hạn)' : ''}`}
                    </div>
                  </div>
                  <div className={`amount ${b > 0 ? 'income' : b < 0 ? 'negative' : ''}`}>
                    {formatVND(Math.abs(b))}
                  </div>
                </button>
                {open && (
                  <div className="row-menu">
                    {b > 0 && (
                      <button type="button" className="primary" onClick={() => start(p, false, b, `${p.name} trả nợ`)}>
                        <HandCoins size={16} aria-hidden="true" /> Thu nợ
                      </button>
                    )}
                    {b < 0 && (
                      <button type="button" className="primary" onClick={() => start(p, true, -b, `Trả nợ ${p.name}`)}>
                        <HandCoins size={16} aria-hidden="true" /> Trả nợ
                      </button>
                    )}
                    <button type="button" onClick={() => start(p, true)}>
                      Cho vay thêm
                    </button>
                    <button type="button" onClick={() => start(p, false)}>
                      Vay thêm
                    </button>
                    <button type="button" onClick={() => setDueEditing(dueEditing === p.id ? null : p.id)}>
                      <CalendarDays size={16} aria-hidden="true" /> Hẹn trả
                    </button>
                    {b !== 0 && (
                      <button type="button" onClick={() => letGo(p, b)}>
                        <Eraser size={16} aria-hidden="true" /> {b > 0 ? 'Không đòi nữa' : 'Được xoá nợ'}
                      </button>
                    )}
                    {b === 0 && (
                      <button type="button" onClick={() => finish(p)}>
                        <Check size={16} aria-hidden="true" /> Đóng sổ
                      </button>
                    )}
                    <button type="button" onClick={() => setEditingId(p.id)}>
                      <Pencil size={16} aria-hidden="true" /> Sửa
                    </button>
                    <button type="button" className="danger" onClick={() => remove(p)}>
                      <Trash2 size={16} aria-hidden="true" /> Xoá sổ
                    </button>
                  </div>
                )}
                {open && dueEditing === p.id && (
                  <div className="form inset">
                    <OptionalDate
                      label="Hẹn trả ngày"
                      value={p.dueDate ?? ''}
                      onChange={(value) => apply(() => setPersonDue(data, p.id, value || null))}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {adding ? (
        <PersonForm
          onCancel={() => setAdding(false)}
          onSave={(name, owed, dueDate) => apply(() => addPerson(data, { name, owed, dueDate }), `Đã thêm sổ ${name.trim()}`) && (setAdding(false), true)}
        />
      ) : (
        <button type="button" className="block ghost" onClick={() => setAdding(true)}>
          <UserPlus size={18} aria-hidden="true" /> Thêm người
        </button>
      )}

      {settled.length > 0 && (
        <p className="muted settled-line">
          Đã đóng sổ:{' '}
          {settled.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ', '}
              <button type="button" className="link-button" onClick={() => apply(() => restoreSource(data, p.id), `Đã mở lại sổ ${p.name}`)}>
                <Plus size={12} aria-hidden="true" /> {p.name}
              </button>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
