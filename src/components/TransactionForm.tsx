import { ChevronDown, Copy, Repeat, Trash2 } from 'lucide-react';
import { Fragment, useState, type CSSProperties, type FormEvent } from 'react';
import { amountFromExpression, parseNumber } from '../amount';
import { CURRENCIES, eventCurrency, formatRate, lastRate, toVND } from '../currency';
import { accountBalances } from '../balances';
import { categoriesFor, parentCategoryId } from '../categories';
import { todayISO } from '../dates';
import { DEBT_ACTIONS, debtActionOf, NEW_PERSON_ID, people, unrecordedDebt, type DebtAction, type DebtExcess } from '../debts';
import { activeEvents } from '../events';
import { formatVND } from '../format';
import { categoryIcon, IconBadge, subcategoryIcon } from '../icons';
import { activeSources, cardReserve } from '../sources';
import { lastUsed, type TransactionInput } from '../transactions';
import type { AppData, Source, Transaction, TransactionType } from '../types';
import AmountInput from './AmountInput';
import { INSTALLMENT_MONTHS } from '../installments';
import InfoTip from './InfoTip';
import OptionalDate from './OptionalDate';
import SplitBill, { computeSplit, type SplitResult, type SplitState } from './SplitBill';

/** Stands for a person typed in the form who has no debt book yet. */
export const NEW_PERSON = NEW_PERSON_ID;

export type RepeatKind = 'weekly' | 'monthly' | 'yearly';

export interface SubmitOptions {
  /** Also keep it as a quick template (adding only). */
  saveTemplate: boolean;
  /** A shared bill (adding an expense only): my share + what each person owes. */
  split?: SplitResult;
  /** Make it a recurring item from this date (adding only). */
  repeat?: RepeatKind;
  /** Lending / borrowing: a new person to create (input uses NEW_PERSON), and when they pay back. */
  debt?: { newPersonName?: string; personId: string; dueDate?: string; action: DebtAction; excess?: DebtExcess };
}

interface Props {
  data: AppData;
  /** Transaction being edited; undefined when adding. */
  editing?: Transaction;
  /** Values to start a new transaction with (e.g. from the salary reminder). */
  prefill?: TransactionInput;
  /** Recording a recurring item: it already repeats. */
  hideRepeat?: boolean;
  error: string | null;
  onSubmit: (input: TransactionInput, options: SubmitOptions) => void;
  onDelete?: () => void;
  /** Editing only: start a new transaction with the same values. */
  onDuplicate?: () => void;
  /** Editing only: make it repeat every month. */
  onRepeat?: () => void;
  onCancel: () => void;
}

type Kind = TransactionType | 'debt';

const GRID_COLUMNS = 4;

const KINDS: { id: Kind; label: string }[] = [
  { id: 'expense', label: 'Chi' },
  { id: 'income', label: 'Thu' },
  { id: 'transfer', label: 'Chuyển' },
  { id: 'debt', label: 'Vay/nợ' },
];

export const REPEAT_LABELS: Record<RepeatKind, string> = { weekly: 'hằng tuần', monthly: 'hằng tháng', yearly: 'hằng năm' };

function defaultsFor(data: AppData, type: TransactionType) {
  const last = lastUsed(data, type);
  const active = activeSources(data).filter((s) => s.kind !== 'person');
  const sourceId = (last?.sourceId && active.some((s) => s.id === last.sourceId) ? last.sourceId : '') || active[0]?.id || '';
  return {
    categoryId: last?.categoryId ?? '',
    sourceId,
    toSourceId:
      (last?.toSourceId && active.some((s) => s.id === last.toSourceId) ? last.toSourceId : '') ||
      active.find((s) => s.id !== sourceId)?.id ||
      '',
  };
}

function SourceSelect({
  label,
  value,
  sources,
  onChange,
}: {
  label: string;
  value: string;
  sources: Source[];
  onChange: (id: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>
          Chọn tài khoản
        </option>
        {sources.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
            {s.archived ? ' (đã ẩn)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function TransactionForm({
  data,
  editing,
  prefill,
  hideRepeat,
  error,
  onSubmit,
  onDelete,
  onDuplicate,
  onRepeat,
  onCancel,
}: Props) {
  const filled = editing ?? prefill;
  const initial = filled ?? { type: 'expense' as const, ...defaultsFor(data, 'expense') };
  const initialDebt = filled ? debtActionOf(data, filled, editing) : null;
  const initialOut = initialDebt ? DEBT_ACTIONS.find((a) => a.id === initialDebt)!.out : true;

  const [kind, setKind] = useState<Kind>(initialDebt ? 'debt' : initial.type);
  const type: TransactionType = kind === 'debt' ? 'transfer' : kind;
  const [amountText, setAmountText] = useState(filled ? String(filled.amount || '') : '');
  const [date, setDate] = useState(filled?.date ?? todayISO());
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [sourceId, setSourceId] = useState(initial.sourceId);
  const [toSourceId, setToSourceId] = useState(initial.toSourceId ?? '');
  const [note, setNote] = useState(filled?.note ?? '');
  // A new expense during a trip defaults to it; editing keeps its own tag.
  const [eventId, setEventId] = useState(
    editing ? (editing.eventId ?? '') : (filled?.eventId ?? activeEvents(data, filled?.date ?? todayISO())[0]?.id ?? ''),
  );
  const eventOptions = data.events.filter((e) => !e.closed || e.id === eventId);
  // Spending abroad: typed in that currency with a rate; saved in VND. A trip starts in its last currency.
  const [currency, setCurrency] = useState(
    filled?.foreign?.currency ?? (!filled && eventId ? (eventCurrency(data, eventId) ?? '') : ''),
  );
  const [foreignText, setForeignText] = useState(filled?.foreign ? formatRate(filled.foreign.amount) : '');
  const [rateText, setRateText] = useState(() => {
    const rate = filled?.foreign?.rate ?? (currency ? lastRate(data, currency) : undefined);
    return rate ? formatRate(rate) : '';
  });
  const [saveTemplate, setSaveTemplate] = useState(false);
  const [splitOn, setSplitOn] = useState(false);
  const [splitState, setSplitState] = useState<SplitState>({ rows: [], includeMe: true });
  const [repeat, setRepeat] = useState<RepeatKind | ''>('');
  // Card purchase paid in monthly instalments.
  const [instOn, setInstOn] = useState(!!editing?.installment);
  const [instMonths, setInstMonths] = useState(editing?.installment?.months ?? 12);
  const [instFeeText, setInstFeeText] = useState(editing?.installment?.feePerMonth ? String(editing.installment.feePerMonth) : '');
  const [moreOpen, setMoreOpen] = useState(false);
  // Card spending paid out of the savings in the reserve that pays the card.
  const [fromReserve, setFromReserve] = useState(!!filled?.fromReserve);

  // Lending / borrowing: the person and your own account on the other side.
  const [debtAction, setDebtAction] = useState<DebtAction>(initialDebt ?? 'lend');
  const [personId, setPersonId] = useState(
    initialDebt ? (initialOut ? (filled?.toSourceId ?? '') : (filled?.sourceId ?? '')) : '',
  );
  // A name typed in quick entry for someone without a debt book.
  const [newPersonName, setNewPersonName] = useState(
    prefill && 'newPerson' in prefill ? String(prefill.newPerson ?? '') : '',
  );
  const [ownId, setOwnId] = useState(
    initialDebt ? (initialOut ? (filled?.sourceId ?? '') : (filled?.toSourceId ?? '')) : defaultsFor(data, 'transfer').sourceId,
  );
  const [dueDate, setDueDate] = useState('');
  const [excess, setExcess] = useState<DebtExcess>('old_debt');
  const debtOut = DEBT_ACTIONS.find((a) => a.id === debtAction)!.out;
  const persons = people(data, true).filter((p) => !p.archived || p.id === personId);
  const personBalance = personId && personId !== NEW_PERSON ? (accountBalances(data)[personId] ?? 0) : 0;
  const personName = persons.find((p) => p.id === personId)?.name;

  const foreignOn = !!currency && (kind === 'expense' || kind === 'income');
  const foreignAmount = parseNumber(foreignText);
  const rate = parseNumber(rateText);
  const foreignVND = foreignAmount && foreignAmount > 0 && rate && rate > 0 ? toVND(foreignAmount, rate) : null;
  const amount = foreignOn ? foreignVND : amountFromExpression(amountText);

  function chooseCurrency(code: string) {
    setCurrency(code);
    const last = code ? lastRate(data, code) : undefined;
    setRateText(last ? formatRate(last) : '');
    // Coming back to VND keeps what was worked out.
    if (!code && foreignVND) setAmountText(String(foreignVND));
  }
  // Paying back more than the book shows: the rest is an old debt the app will add first.
  // Editing works the same way, read without the payment itself (fixing one saved as a loan).
  const missingDebt =
    kind === 'debt' && personId && amount
      ? personId === NEW_PERSON
        ? debtAction === 'repay' || debtAction === 'collect'
          ? amount
          : 0
        : unrecordedDebt(data, personId, debtAction, amount, editing?.id)
      : 0;
  // Part of it settles a recorded debt: the extra may be interest rather than an older debt.
  const canBeInterest = !editing && missingDebt > 0 && personId !== NEW_PERSON && !!amount && missingDebt < amount;
  const parentId = parentCategoryId(data, categoryId);
  // Keep the edited transaction's subcategory visible even if it was hidden since.
  const subcategories = data.subcategories.filter(
    (s) => s.parentId === parentId && (!s.hidden || s.id === editing?.categoryId),
  );
  const [subOpen, setSubOpen] = useState(editing ? editing.categoryId !== parentId : false);
  const topCategories = type === 'transfer' ? [] : categoriesFor(type);
  const selectedIndex = topCategories.findIndex((c) => c.id === parentId);
  const hasSubs = subcategories.length > 0;
  // The dropdown opens under the grid row that holds the selected category.
  const dropdownAfter =
    selectedIndex >= 0 && hasSubs && subOpen
      ? Math.min(
          Math.floor(selectedIndex / GRID_COLUMNS) * GRID_COLUMNS + GRID_COLUMNS - 1,
          topCategories.length - 1,
        )
      : -1;
  // Keep the edited transaction's accounts selectable even if they were archived since.
  const sources = data.sources.filter(
    (s) => (!s.archived || s.id === editing?.sourceId || s.id === editing?.toSourceId) && s.kind !== 'person',
  );

  const showDue = kind === 'debt' && (debtAction === 'lend' || debtAction === 'borrow');
  const canRepeat = !editing && !hideRepeat && kind !== 'debt' && !splitOn;
  const canTemplate = !editing && kind !== 'debt';
  // An expense someone else paid for you: you owe them (their debt book is the "account").
  const paidByPerson = kind === 'expense' && (sourceId === NEW_PERSON || persons.some((p) => p.id === sourceId));
  const canSplit = !editing && kind === 'expense' && !paidByPerson && !instOn;
  const showEvent = kind === 'expense' && eventOptions.length > 0;
  const cardSource = data.sources.find((s) => s.id === sourceId);
  const canInstall =
    kind === 'expense' && !splitOn && !!cardSource && (cardSource.kind === 'credit_card' || cardSource.kind === 'paylater');
  const reserve = kind === 'expense' && !(canInstall && instOn) ? cardReserve(data, sourceId) : null;
  const instFee = /^0*$/.test(instFeeText) ? 0 : (amountFromExpression(instFeeText) ?? 0);
  const moreSummary = [
    showEvent && eventId ? eventOptions.find((e) => e.id === eventId)?.name : '',
    canSplit && splitOn ? 'Chia bill' : '',
    canInstall && instOn ? `Trả góp ${instMonths} kỳ` : '',
    canRepeat && repeat ? `Lặp lại ${REPEAT_LABELS[repeat]}` : '',
    canTemplate && saveTemplate ? 'Lưu mẫu' : '',
    foreignOn ? currency : '',
  ].filter(Boolean);
  const canForeign = kind === 'expense' || kind === 'income';
  const hasMore = showEvent || canSplit || canRepeat || canTemplate || canInstall || canForeign;

  function switchKind(next: Kind) {
    if (next === kind) return;
    setKind(next);
    if (next === 'debt') return;
    const defaults = defaultsFor(data, next);
    setCategoryId(defaults.categoryId);
    if (!editing) {
      setSourceId(defaults.sourceId);
      setToSourceId(defaults.toSourceId);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (kind === 'debt') {
      const person = personId;
      onSubmit(
        {
          type: 'transfer',
          amount: amount ?? 0,
          date,
          categoryId: '',
          sourceId: debtOut ? ownId : person,
          toSourceId: debtOut ? person : ownId,
          note,
        },
        {
          saveTemplate: false,
          debt: {
            personId: person,
            ...(person === NEW_PERSON ? { newPersonName } : {}),
            ...(dueDate && showDue ? { dueDate } : {}),
            action: debtAction,
            ...(canBeInterest ? { excess } : {}),
          },
        },
      );
      return;
    }
    onSubmit(
      {
        type,
        amount: amount ?? 0,
        date,
        categoryId: type === 'transfer' ? '' : categoryId,
        sourceId,
        ...(type === 'transfer' ? { toSourceId } : {}),
        note,
        ...(type === 'expense' && eventId ? { eventId } : {}),
        ...(reserve && fromReserve ? { fromReserve: true } : {}),
        ...(canInstall && instOn ? { installment: { months: instMonths, feePerMonth: instFee } } : {}),
        ...(foreignOn ? { foreign: { currency, amount: foreignAmount ?? 0, rate: rate ?? 0 } } : {}),
      },
      {
        saveTemplate: canTemplate && saveTemplate,
        split: canSplit && splitOn && splitState.rows.length > 0 ? computeSplit(splitState, amount ?? 0) : undefined,
        repeat: canRepeat && repeat ? repeat : undefined,
        // Someone new paid for it: their debt book is created first.
        ...(paidByPerson && sourceId === NEW_PERSON ? { debt: { personId: NEW_PERSON, newPersonName, action: 'borrow' as const } } : {}),
      },
    );
  }

  return (
    <form className="card form" onSubmit={handleSubmit}>
      <h2>{editing ? 'Sửa giao dịch' : 'Thêm giao dịch'}</h2>

      <div className="segmented four" role="group" aria-label="Loại giao dịch">
        {KINDS.map((k) => (
          <button key={k.id} type="button" className={kind === k.id ? 'active' : ''} onClick={() => switchKind(k.id)}>
            {k.label}
          </button>
        ))}
      </div>

      {foreignOn ? (
        <div className="foreign-amount">
          <div className="two-cols">
            <label>
              Số tiền ({currency})
              <input
                inputMode="decimal"
                value={foreignText}
                onChange={(e) => setForeignText(e.target.value)}
                placeholder="ví dụ 12,5"
                autoFocus={!filled}
              />
            </label>
            <label>
              Tỉ giá (1 {currency} = ? ₫)
              <input inputMode="decimal" value={rateText} onChange={(e) => setRateText(e.target.value)} placeholder="ví dụ 25.400" />
            </label>
          </div>
          <p className="muted debt-hint">
            {foreignVND ? `= ${formatVND(foreignVND)}` : 'Nhập số tiền và tỉ giá để quy ra VND.'}
            <button type="button" className="link-button" onClick={() => chooseCurrency('')}>
              Nhập bằng VND
            </button>
          </p>
        </div>
      ) : (
        <AmountInput label="Số tiền" value={amountText} onChange={setAmountText} autoOpen={!filled} />
      )}

      {kind === 'debt' ? (
        <>
          <div className="choice-chips" role="group" aria-label="Vay hay trả">
            {DEBT_ACTIONS.map((a) => (
              <button
                key={a.id}
                type="button"
                className={debtAction === a.id ? 'active' : ''}
                aria-pressed={debtAction === a.id}
                onClick={() => setDebtAction(a.id)}
              >
                {a.label}
              </button>
            ))}
          </div>
          <label>
            {debtAction === 'lend' ? 'Cho ai vay' : debtAction === 'borrow' ? 'Vay của ai' : debtAction === 'collect' ? 'Ai trả nợ' : 'Trả nợ cho ai'}
            <select value={personId} onChange={(e) => setPersonId(e.target.value)}>
              <option value="" disabled>
                Chọn người
              </option>
              {persons.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value={NEW_PERSON}>+ Người mới…</option>
            </select>
          </label>
          {personId === NEW_PERSON && (
            <input aria-label="Tên người mới" placeholder="Tên, ví dụ Nam, chị Lan" value={newPersonName} onChange={(e) => setNewPersonName(e.target.value)} />
          )}
          {personName && (
            <p className="muted debt-hint">
              {personBalance > 0
                ? `${personName} đang nợ bạn ${formatVND(personBalance)}`
                : personBalance < 0
                  ? `Bạn đang nợ ${personName} ${formatVND(-personBalance)}`
                  : `Hiện không ai nợ ai`}
              {personBalance !== 0 && !amountText && (debtAction === 'collect' || debtAction === 'repay') && (
                <button type="button" className="link-button" onClick={() => setAmountText(String(Math.abs(personBalance)))}>
                  Điền {formatVND(Math.abs(personBalance))}
                </button>
              )}
            </p>
          )}
          {canBeInterest && (
            <div className="debt-excess">
              <span className="muted">Phần dư {formatVND(missingDebt)} so với sổ là:</span>
              <div className="choice-chips two" role="group" aria-label="Phần dư là">
                <button type="button" className={excess === 'old_debt' ? 'active' : ''} onClick={() => setExcess('old_debt')}>
                  Nợ cũ chưa ghi
                </button>
                <button type="button" className={excess === 'interest' ? 'active' : ''} onClick={() => setExcess('interest')}>
                  Tiền lãi
                </button>
              </div>
              {excess === 'interest' && (
                <p className="muted debt-hint">
                  Trả hết nợ {formatVND((amount ?? 0) - missingDebt)}, còn {formatVND(missingDebt)} ghi là{' '}
                  {debtAction === 'collect' ? 'khoản thu Lãi' : 'khoản chi Lãi vay'}.
                </p>
              )}
            </div>
          )}
          {missingDebt > 0 && !canBeInterest && (
            <p className="muted debt-hint">
              Sổ chưa ghi đủ khoản nợ này: app sẽ ghi thêm nợ cũ {formatVND(missingDebt)} để trả xong không thành nợ ngược
              lại.
            </p>
          )}
          <SourceSelect label={debtOut ? 'Từ tài khoản' : 'Vào tài khoản'} value={ownId} sources={sources} onChange={setOwnId} />
        </>
      ) : type === 'transfer' ? (
        <>
          <SourceSelect label="Từ tài khoản" value={sourceId} sources={sources} onChange={setSourceId} />
          <SourceSelect label="Đến tài khoản" value={toSourceId} sources={sources} onChange={setToSourceId} />
        </>
      ) : (
        <>
          <fieldset className="category-grid">
            <legend>Danh mục</legend>
            {topCategories.map((c, index) => (
              <Fragment key={c.id}>
                <button
                  type="button"
                  className={parentId === c.id ? 'selected' : ''}
                  aria-pressed={parentId === c.id}
                  aria-expanded={parentId === c.id && hasSubs ? subOpen : undefined}
                  onClick={() => {
                    if (parentId === c.id) setSubOpen((open) => !open);
                    else {
                      setCategoryId(c.id);
                      setSubOpen(true);
                    }
                  }}
                >
                  <IconBadge style={categoryIcon(c.id)} size={40} />
                  <span>{c.label}</span>
                </button>
                {index === dropdownAfter && (
                  <div
                    className="sub-dropdown"
                    role="group"
                    aria-label="Danh mục con"
                    style={{ '--c': categoryIcon(parentId).color } as CSSProperties}
                  >
                    <button
                      type="button"
                      className={categoryId === parentId ? 'selected' : ''}
                      aria-pressed={categoryId === parentId}
                      onClick={() => setCategoryId(parentId)}
                    >
                      <IconBadge style={categoryIcon(parentId)} size={32} />
                      <span>Chung</span>
                    </button>
                    {subcategories.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className={categoryId === s.id ? 'selected' : ''}
                        aria-pressed={categoryId === s.id}
                        onClick={() => setCategoryId(s.id)}
                      >
                        <IconBadge style={subcategoryIcon(s.id, parentId)} size={32} />
                        <span>{s.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </Fragment>
            ))}
          </fieldset>
          {type === 'expense' ? (
            <>
              <label>
                Trả bằng
                <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                  <option value="" disabled>
                    Chọn tài khoản
                  </option>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.archived ? ' (đã ẩn)' : ''}
                    </option>
                  ))}
                  <optgroup label="Người khác trả hộ (bạn nợ lại)">
                    {persons.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} trả hộ
                      </option>
                    ))}
                    <option value={NEW_PERSON}>+ Người mới trả hộ…</option>
                  </optgroup>
                </select>
              </label>
              {sourceId === NEW_PERSON && (
                <input
                  aria-label="Tên người trả hộ"
                  placeholder="Tên người trả hộ, ví dụ Nam"
                  value={newPersonName}
                  onChange={(e) => setNewPersonName(e.target.value)}
                />
              )}
              {paidByPerson && <p className="muted debt-hint">Khoản chi vẫn tính vào danh mục; sổ nợ ghi bạn nợ người đó.</p>}
              {reserve && (
                <label className="checkbox small">
                  <input type="checkbox" checked={fromReserve} onChange={(e) => setFromReserve(e.target.checked)} />
                  Lấy tiền dự phòng trong {reserve.name} trả
                  <InfoTip>
                    Khoản này trả bằng tiền để dành sẵn trong {reserve.name}: không trừ vào tiền tiêu tuần này và không
                    cần chuyển tiền vào {reserve.name} để trả thẻ. Vẫn tính trong tổng chi.
                  </InfoTip>
                </label>
              )}
            </>
          ) : (
            <SourceSelect label="Vào tài khoản" value={sourceId} sources={sources} onChange={setSourceId} />
          )}
        </>
      )}

      <div className="one-col">
        <label>
          Ngày
          <input type="date" value={date} onChange={(e) => setDate(e.target.value || todayISO())} />
        </label>
        {showDue && <OptionalDate label="Hẹn trả (nếu có)" value={dueDate} onChange={setDueDate} />}
      </div>

      <label>
        Ghi chú
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Không bắt buộc" />
      </label>

      {hasMore && (
        <div className={`more-options ${moreOpen ? 'open' : ''}`}>
          <button type="button" className="more-toggle" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>
            <span>
              Tuỳ chọn khác
              {!moreOpen && moreSummary.length > 0 && <span className="muted"> · {moreSummary.join(' · ')}</span>}
            </span>
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          {moreOpen && (
            <div className="more-body">
              {showEvent && (
                <label>
                  Sự kiện / chuyến đi
                  <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
                    <option value="">Không gắn</option>
                    {eventOptions.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {canForeign && (
                <label>
                  Loại tiền
                  <select value={currency} onChange={(e) => chooseCurrency(e.target.value)}>
                    <option value="">VND</option>
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} · {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {canRepeat && (
                <label>
                  Lặp lại
                  <select value={repeat} onChange={(e) => setRepeat(e.target.value as RepeatKind | '')}>
                    <option value="">Không lặp lại</option>
                    <option value="weekly">Hằng tuần (cùng thứ)</option>
                    <option value="monthly">Hằng tháng (ngày {Number(date.slice(8))})</option>
                    <option value="yearly">
                      Hằng năm (ngày {date.slice(8)}/{date.slice(5, 7)})
                    </option>
                  </select>
                </label>
              )}

              {canInstall && (
                <label className="checkbox small">
                  <input type="checkbox" checked={instOn} onChange={(e) => setInstOn(e.target.checked)} />
                  Trả góp (chia đều theo kỳ sao kê)
                </label>
              )}
              {canInstall && instOn && (
                <>
                  <div className="two-cols">
                    <label>
                      Số kỳ
                      <select value={instMonths} onChange={(e) => setInstMonths(Number(e.target.value))}>
                        {INSTALLMENT_MONTHS.map((m) => (
                          <option key={m} value={m}>
                            {m} tháng
                          </option>
                        ))}
                      </select>
                    </label>
                    <AmountInput label="Phí mỗi kỳ (nếu có)" value={instFeeText} onChange={setInstFeeText} allowZero />
                  </div>
                  {!!amount && (
                    <p className="muted debt-hint">
                      Mỗi kỳ sao kê khoảng {formatVND(Math.ceil(amount / instMonths))}
                      {instFee > 0 ? ` + phí ${formatVND(instFee)}` : ''}; tiền tiêu chỉ bị trừ phần đã tới kỳ.
                    </p>
                  )}
                </>
              )}
              {canSplit && (
                <label className="checkbox small">
                  <input type="checkbox" checked={splitOn} onChange={(e) => setSplitOn(e.target.checked)} />
                  Chia bill với người khác
                  <InfoTip>
                    Chỉ phần của bạn tính là chi tiêu; phần của từng người thành tiền họ nợ bạn (xem ở Tài khoản
                    → Nợ & cho vay). Mặc định chia đều, bấm vào số để tự nhập phần từng người.
                  </InfoTip>
                </label>
              )}
              {canSplit && splitOn && (
                <SplitBill data={data} total={amount ?? 0} value={splitState} onChange={setSplitState} />
              )}

              {canTemplate && (
                <label className="checkbox small">
                  <input type="checkbox" checked={saveTemplate} onChange={(e) => setSaveTemplate(e.target.checked)} />
                  Lưu làm mẫu nhanh
                  <InfoTip>
                    Mẫu nhanh hiện thành nút ở tab Giao dịch. Bấm một lần là ghi lại đúng giao dịch này cho ngày
                    hôm đó. Sửa hoặc xoá mẫu ở Cài đặt → Mẫu nhanh.
                  </InfoTip>
                </label>
              )}
            </div>
          )}
        </div>
      )}

      {error && <p className="message error">{error}</p>}

      {(onDuplicate || onRepeat || onDelete) && (
        <div className="row-actions wrap-actions edit-actions">
          {onDuplicate && (
            <button type="button" onClick={onDuplicate}>
              <Copy size={16} aria-hidden="true" /> Nhân bản
            </button>
          )}
          {onRepeat && (
            <button type="button" onClick={onRepeat}>
              <Repeat size={16} aria-hidden="true" /> Lặp lại hằng tháng
            </button>
          )}
          {onDelete && (
            <button type="button" className="danger" onClick={onDelete}>
              <Trash2 size={16} aria-hidden="true" /> Xoá
            </button>
          )}
        </div>
      )}

      <div className="row-actions sticky-actions form-actions">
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
