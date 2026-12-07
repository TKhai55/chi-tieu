import { Check, Coins, CreditCard, ExternalLink, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { amountFromExpression, parseNumber } from '../amount';
import { GOLD_PRICE_URL, goldValue, parseGoldPrice, updateGoldPrice } from '../gold';
import {
  accountBalances,
  adjustBalance,
  groupedBalances,
  hasTransactions,
  pendingOut,
  realBalance,
  totals,
} from '../balances';
import { cardUsage, heldForCards, markCardTransfersDone } from '../credit';
import { dueDateFor, lastStatementDate, REMIND_DAYS, statementInfo } from '../statements';
import { unbilledInstallments } from '../installments';
import { maturityDate, TERM_MONTHS, termInterest, termStatus } from '../termDeposits';
import { todayISO } from '../dates';
import { ValidationError } from '../errors';
import { formatVND } from '../format';
import { formatWeekdayDate } from '../payday';
import { IconBadge, sourceKindIcon } from '../icons';
import {
  cardPayMode,
  activeSources,
  addSource,
  defaultSpendable,
  isSpendable,
  isCredit,
  removeSource,
  restoreSource,
  SOURCE_KIND_LABELS,
  updateSource,
  type SourceInput,
} from '../sources';
import type { AppData, CardPayMode, Source, SourceKind } from '../types';
import type { TransactionInput } from '../transactions';
import AmountInput from './AmountInput';
import DebtsSection from './DebtsSection';
import GoalsSection from './GoalsSection';
import InfoTip from './InfoTip';
import { useDialogs } from './Dialogs';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
  onStartTransaction: (input: TransactionInput) => void;
}

// People's debt books are created in "Nợ & cho vay", not as accounts.
const KINDS = (Object.keys(SOURCE_KIND_LABELS) as SourceKind[]).filter((k) => k !== 'person');
function ddmm(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}`;
}

const DAYS_OF_MONTH = Array.from({ length: 31 }, (_, i) => i + 1);

/**
 * Credit cards usually owe money, but can hold a surplus when more was paid in than spent.
 * The amount is always typed as a positive number; this picks its sign.
 */
function OweToggle({ surplus, onChange }: { surplus: boolean; onChange: (surplus: boolean) => void }) {
  return (
    <div className="segmented" role="group" aria-label="Thẻ đang nợ hay đang dư">
      <button type="button" className={!surplus ? 'active' : ''} onClick={() => onChange(false)}>
        Đang nợ
      </button>
      <button type="button" className={surplus ? 'active' : ''} onClick={() => onChange(true)}>
        Đang dư
      </button>
    </div>
  );
}

function SourceForm({
  data,
  selfId,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  data: AppData;
  /** The account being edited, so it is not offered as its own paying account. */
  selfId?: string;
  initial: SourceInput;
  submitLabel: string;
  onSubmit: (input: SourceInput) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [kind, setKind] = useState<SourceKind>(initial.kind);
  const [spendable, setSpendable] = useState(isSpendable(initial));
  // Follow the kind's default until the user flips the switch themselves.
  const [spendableTouched, setSpendableTouched] = useState(initial.spendable !== undefined);
  // Credit accounts show debt as a positive "amount owed".
  const [balanceText, setBalanceText] = useState(
    initial.openingBalance ? String(Math.abs(initial.openingBalance)) : '',
  );
  const balance = /^0*$/.test(balanceText) ? 0 : amountFromExpression(balanceText);
  const [surplus, setSurplus] = useState(isCredit(initial.kind) && initial.openingBalance > 0);
  const [limitText, setLimitText] = useState(initial.creditLimit ? String(initial.creditLimit) : '');
  const limit = /^0*$/.test(limitText) ? 0 : amountFromExpression(limitText);
  const [payerId, setPayerId] = useState(initial.paymentSourceId ?? '');
  const [payMode, setPayMode] = useState<CardPayMode>(cardPayMode(initial));
  const [statementDay, setStatementDay] = useState(initial.statementDay ?? 0);
  const [dueDay, setDueDay] = useState(initial.dueDay ?? 0);
  const [feeText, setFeeText] = useState(initial.periodFee ? String(initial.periodFee) : '');
  const fee = /^0*$/.test(feeText) ? 0 : amountFromExpression(feeText);
  // Savings: a term deposit.
  const [termOn, setTermOn] = useState(!!initial.term);
  const [termStart, setTermStart] = useState(initial.term?.start ?? todayISO());
  const [termMonths, setTermMonths] = useState(initial.term?.months ?? 6);
  const [rateText, setRateText] = useState(initial.term ? String(initial.term.rate).replace('.', ',') : '');
  // Investment: gold held, in chỉ.
  const [goldText, setGoldText] = useState(initial.gold ? String(initial.gold.chi).replace('.', ',') : '');
  const rate = Number(rateText.replace(',', '.'));
  const payers = data.sources.filter((s) => !s.archived && !isCredit(s.kind) && s.kind !== 'person' && s.id !== selfId);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit({
      name,
      kind,
      // NaN fails validation and shows an error instead of silently saving 0.
      openingBalance: balance === null ? Number.NaN : isCredit(kind) && !surplus ? -balance : balance,
      spendable,
      ...(isCredit(kind)
        ? {
            creditLimit: limit === null ? Number.NaN : limit,
            paymentSourceId: payerId || undefined,
            cardPayMode: payMode,
            statementDay,
            dueDay,
            periodFee: fee === null ? Number.NaN : fee,
          }
        : {}),
      ...(kind === 'investment' && goldText.trim() ? { gold: { chi: parseNumber(goldText) ?? Number.NaN } } : {}),
      ...(kind === 'savings' && termOn
        ? { term: { start: termStart, months: termMonths, rate: rateText.trim() ? rate : Number.NaN } }
        : {}),
    });
  }

  return (
    <form className="form" onSubmit={handleSubmit}>
      <input
        aria-label="Tên tài khoản"
        placeholder="Ví dụ: VCB, MoMo, Ví Thần Tài, Thẻ VIB"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <select
        aria-label="Loại"
        value={kind}
        onChange={(e) => {
          const next = e.target.value as SourceKind;
          setKind(next);
          if (!spendableTouched) setSpendable(defaultSpendable(next));
        }}
      >
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {SOURCE_KIND_LABELS[k]}
          </option>
        ))}
      </select>
      {isCredit(kind) && <OweToggle surplus={surplus} onChange={setSurplus} />}
      <AmountInput
        label={
          !isCredit(kind)
            ? 'Số dư hiện tại'
            : surplus
              ? 'Số tiền đang dư trong thẻ'
              : 'Dư nợ hiện tại (hạn mức − hạn mức khả dụng)'
        }
        value={balanceText}
        onChange={setBalanceText}
        allowZero
      />
      {kind === 'investment' && (
        <label>
          <span>
            Vàng đang giữ (chỉ, không bắt buộc)
            <InfoTip>
              1 lượng (cây) = 10 chỉ. Có số chỉ thì bấm vào tài khoản → Cập nhật giá vàng để số dư theo giá mới. Mua thêm
              vàng: ghi chuyển tiền vào tài khoản này rồi sửa số chỉ.
            </InfoTip>
          </span>
          <input inputMode="decimal" value={goldText} onChange={(e) => setGoldText(e.target.value)} placeholder="ví dụ 2 hoặc 0,5" />
        </label>
      )}
      {kind === 'savings' && (
        <>
          <label className="checkbox">
            <input type="checkbox" checked={termOn} onChange={(e) => setTermOn(e.target.checked)} />
            <span className="checkbox-text">Gửi có kỳ hạn (nhắc khi đáo hạn, tự tính lãi)</span>
          </label>
          {termOn && (
            <>
              <div className="two-cols">
                <label>
                  Ngày gửi
                  <input
                    type="date"
                    value={termStart}
                    onChange={(e) => e.target.value && setTermStart(e.target.value)}
                  />
                </label>
                <label>
                  Kỳ hạn
                  <select value={termMonths} onChange={(e) => setTermMonths(Number(e.target.value))}>
                    {TERM_MONTHS.map((m) => (
                      <option key={m} value={m}>
                        {m} tháng
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Lãi suất (%/năm)
                <input
                  inputMode="decimal"
                  placeholder="Ví dụ 5,2"
                  value={rateText}
                  onChange={(e) => setRateText(e.target.value)}
                />
              </label>
              {rateText.trim() && Number.isFinite(rate) && (
                <p className="muted form-note">
                  Đáo hạn {formatWeekdayDate(maturityDate({ start: termStart, months: termMonths, rate }))}, lãi khoảng{' '}
                  {formatVND(termInterest(balance ?? 0, { start: termStart, months: termMonths, rate }))}.
                </p>
              )}
            </>
          )}
        </>
      )}
      {isCredit(kind) && (
        <>
          <AmountInput label="Hạn mức (không bắt buộc)" value={limitText} onChange={setLimitText} allowZero />
          <label>
            <span>
              Trả thẻ bằng tài khoản
              <InfoTip>
                Tài khoản bạn dùng để trả thẻ này, ví dụ MoMo (Túi Thần Tài) hoặc ngân hàng. Mỗi lần quẹt thẻ, app sẽ
                trừ hoặc giữ tiền ở tài khoản đó theo cách bạn chọn bên dưới, để biết đã có tiền trả thẻ.
              </InfoTip>
            </span>
            <select value={payerId} onChange={(e) => setPayerId(e.target.value)}>
              <option value="">Chưa chọn</option>
              {payers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <div className="two-cols">
            <label>
              Ngày chốt sao kê
              <select value={statementDay} onChange={(e) => setStatementDay(Number(e.target.value))}>
                <option value={0}>Chưa đặt</option>
                {DAYS_OF_MONTH.map((d) => (
                  <option key={d} value={d}>
                    Ngày {d}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Hạn thanh toán
              <select value={dueDay} disabled={!statementDay} onChange={(e) => setDueDay(Number(e.target.value))}>
                <option value={0}>Chưa đặt</option>
                {DAYS_OF_MONTH.map((d) => (
                  <option key={d} value={d}>
                    Ngày {d}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {statementDay > 0 && dueDay > 0 && (
            <p className="muted form-note">
              Ví dụ: chốt sao kê {ddmm(lastStatementDate(statementDay, todayISO()))} → hạn trả{' '}
              {ddmm(dueDateFor(dueDay, lastStatementDate(statementDay, todayISO())))}
            </p>
          )}
          {statementDay > 0 && (
            <AmountInput
              label="Phí cố định mỗi kỳ, chỉ khi có dùng (ví dụ MoMo Ví Trả Sau)"
              value={feeText}
              onChange={setFeeText}
              allowZero
            />
          )}
          {payerId && (
            <label>
              <span>
                Mỗi lần quẹt thẻ
                <InfoTip>
                  Chỉ giữ chỗ: tiền vẫn nằm trong tài khoản đó (khớp số dư ngân hàng) nhưng hiện "giữ trả thẻ"; tới hạn
                  bạn ghi Chuyển tiền sang thẻ (nút "Trả ngay"). Tự chuyển tiền: mỗi lần quẹt, app ghi luôn một lần
                  chuyển sang thẻ, đánh dấu "chờ chuyển" cho tới khi bạn bấm "Đã chuyển".
                </InfoTip>
              </span>
              <select value={payMode} onChange={(e) => setPayMode(e.target.value as CardPayMode)}>
                <option value="reserve">Chỉ giữ chỗ trong tài khoản (mặc định)</option>
                <option value="auto">Tự chuyển tiền sang thẻ</option>
              </select>
            </label>
          )}
        </>
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={spendable}
          onChange={(e) => {
            setSpendable(e.target.checked);
            setSpendableTouched(true);
          }}
        />
        Dùng để chi tiêu
        <InfoTip>
          Tắt cho tài khoản chỉ để dự phòng hoặc tiết kiệm: tiền trong đó không tính vào "Có thể chi". Nếu dự phòng nằm
          chung một tài khoản ngân hàng, hãy tạo thêm tài khoản tên kiểu "VCB – Dự phòng"; app sẽ hiện tổng gộp để đối
          chiếu. Thẻ tín dụng nên để bật.
        </InfoTip>
      </label>
      <div className="row-actions">
        <button type="submit" className="primary">
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Huỷ
          </button>
        )}
      </div>
    </form>
  );
}

function SourceInfo({ data, source, balance }: { data: AppData; source: Source; balance: number }) {
  const usage = isCredit(source.kind) ? cardUsage(data, source) : null;
  const statement = usage ? statementInfo(data, source, todayISO()) : null;
  const installmentLeft = usage ? unbilledInstallments(data, source.id, todayISO()) : 0;
  const statementTone =
    !statement || statement.remaining === 0
      ? 'muted'
      : statement.daysLeft !== null && statement.daysLeft < 0
        ? 'text-danger'
        : statement.daysLeft !== null && statement.daysLeft <= REMIND_DAYS
          ? 'text-warning'
          : 'muted';
  const held = usage ? 0 : heldForCards(data, source.id);
  const waiting = usage ? 0 : pendingOut(data, source.id);
  // Rows with extra lines put the amount next to the name so the lines get the full width.
  const stacked = !!usage || held > 0 || waiting > 0;
  const amount = <div className={`amount ${balance < 0 ? 'negative' : ''}`}>{formatVND(balance)}</div>;
  const term = termStatus(data, source, todayISO());
  const kindLine = [
    SOURCE_KIND_LABELS[source.kind] !== source.name && !usage ? SOURCE_KIND_LABELS[source.kind] : '',
    !isSpendable(source) && source.kind !== 'savings' && source.kind !== 'investment' ? 'Dự phòng, không tiêu' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      <IconBadge style={sourceKindIcon(source.kind)} />
      <div className="row-main">
        {stacked ? (
          <div className="row-head">
            <span>{source.name}</span>
            {amount}
          </div>
        ) : (
          <div>{source.name}</div>
        )}
        {kindLine && <div className="muted wrap">{kindLine}</div>}
        {term && (
          <div className={`card-line ${term.daysLeft <= 3 ? 'text-warning' : 'muted'}`}>
            Kỳ hạn {source.term!.months} tháng · {String(source.term!.rate).replace('.', ',')}%/năm · đáo hạn{' '}
            {ddmm(term.maturity)}/{term.maturity.slice(0, 4)} · lãi ~{formatVND(term.interest)}
          </div>
        )}
        {source.gold && (
          <div className="muted card-line">
            Vàng {String(source.gold.chi).replace('.', ',')} chỉ
            {source.gold.price
              ? ` · ${formatVND(source.gold.price)}/lượng (${ddmm(source.gold.priceDate ?? '')})`
              : ' · chưa nhập giá'}
          </div>
        )}
        {usage && (
          <div className="muted card-line">
            {usage.surplus > 0 ? `Đang dư ${formatVND(usage.surplus)}` : `Đã dùng ${formatVND(usage.used)}`}
            {usage.limit !== null && usage.surplus === 0 && ` / ${formatVND(usage.limit)}`}
          </div>
        )}
        {usage && usage.limit !== null && usage.limit > 0 && (
          <span className="meter card-meter" aria-hidden="true">
            <span style={{ width: `${Math.min(usage.used / usage.limit, 1) * 100}%` }} />
          </span>
        )}
        {statement && statement.amount > 0 && (
          <div className={`card-line ${statementTone}`}>
            Sao kê {ddmm(statement.statementDate)}: {formatVND(statement.amount)}
            {statement.remaining === 0
              ? ' · ✓ đã trả đủ'
              : ` · còn ${formatVND(statement.remaining)}${statement.dueDate ? ` · hạn ${ddmm(statement.dueDate)}` : ''}`}
          </div>
        )}
        {statement && (
          <div className="muted card-line">
            Kỳ này ({ddmm(statement.cycleStart)}–{ddmm(statement.cycleEnd)}): {formatVND(statement.cycleOwed)}
            {statement.cycleOwed > 0 && statement.cycleDueDate && ` · hạn ${ddmm(statement.cycleDueDate)}`}
          </div>
        )}
        {usage && installmentLeft > 0 && (
          <div className="muted card-line">Trả góp chưa tới kỳ {formatVND(installmentLeft)} (chưa tính vào sao kê)</div>
        )}
        {usage && usage.toTransfer > 0 && (
          <div className="card-line text-warning">
            Chờ chuyển {formatVND(usage.toTransfer)} từ {usage.payer?.name ?? 'tài khoản trả thẻ'}
          </div>
        )}
        {held > 0 && (
          <div className="muted card-line">
            Giữ trả thẻ {formatVND(held)} · dùng được{' '}
            <span className={balance - held < 0 ? 'text-danger' : ''}>{formatVND(balance - held)}</span>
          </div>
        )}
        {waiting > 0 && <div className="card-line text-warning">Cần chuyển {formatVND(waiting)} sang thẻ</div>}
      </div>
      {!stacked && amount}
    </>
  );
}

function AdjustForm({
  source,
  currentBalance,
  fresh,
  onSubmit,
  onCancel,
}: {
  source: Source;
  currentBalance: number;
  /** No transactions yet: the opening balance is corrected instead of recording a difference. */
  fresh: boolean;
  onSubmit: (actualBalance: number) => void;
  onCancel: () => void;
}) {
  const credit = isCredit(source.kind);
  const [text, setText] = useState('');
  const [surplus, setSurplus] = useState(false);
  const entered = /^0*$/.test(text) ? 0 : amountFromExpression(text);
  const actual = entered === null ? null : credit && !surplus ? -entered : entered;
  const difference = actual === null || text === '' ? null : actual - currentBalance;

  return (
    <form
      className="form inset"
      onSubmit={(e) => {
        e.preventDefault();
        if (actual !== null && text !== '') onSubmit(actual);
      }}
    >
      {credit && <OweToggle surplus={surplus} onChange={setSurplus} />}
      <AmountInput
        label={!credit ? 'Số dư thực tế đang thấy' : surplus ? 'Số tiền đang dư trong thẻ' : 'Dư nợ thực tế đang thấy'}
        value={text}
        onChange={setText}
        autoOpen
        allowZero
      />
      {difference !== null && (
        <p className="muted">
          {difference === 0
            ? 'Khớp rồi, không cần điều chỉnh.'
            : fresh
              ? 'Tài khoản chưa có giao dịch nên app sửa thẳng số dư ban đầu, không ghi khoản thu/chi nào.'
              : difference > 0
                ? `Chênh +${formatVND(difference)}: sẽ ghi khoản thu "Lãi & lợi nhuận".`
                : `Chênh −${formatVND(-difference)}: sẽ ghi khoản chi "Khác".`}
        </p>
      )}
      <div className="row-actions">
        <button type="submit" className="primary" disabled={difference === null || difference === 0}>
          Điều chỉnh
        </button>
        <button type="button" onClick={onCancel}>
          Huỷ
        </button>
      </div>
    </form>
  );
}

function GoldPriceForm({
  chi,
  currentBalance,
  onSubmit,
  onCancel,
}: {
  chi: number;
  currentBalance: number;
  onSubmit: (pricePerLuong: number) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState('');
  const price = parseGoldPrice(text);
  const value = price === null ? null : goldValue(chi, price);
  const difference = value === null ? null : value - currentBalance;
  return (
    <form
      className="form inset"
      onSubmit={(e) => {
        e.preventDefault();
        if (price !== null) onSubmit(price);
      }}
    >
      <label>
        Giá mua vào 1 lượng hôm nay
        <input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder="ví dụ 152.000.000 hoặc 152tr" autoFocus />
      </label>
      <p className="muted">
        Giá tiệm mua lại của bạn (cột Mua vào), vàng nhẫn hay vàng miếng theo loại bạn giữ.{' '}
        <a href={GOLD_PRICE_URL} target="_blank" rel="noreferrer" className="link-button">
          Xem giá SJC <ExternalLink size={13} aria-hidden="true" />
        </a>
      </p>
      {value !== null && difference !== null && (
        <p className="muted">
          {String(chi).replace('.', ',')} chỉ = <strong>{formatVND(value)}</strong>
          {difference === 0
            ? ', khớp số dư hiện tại.'
            : difference > 0
              ? `: lãi ${formatVND(difference)} so với số dư hiện tại (ghi khoản thu "Lãi & lợi nhuận").`
              : `: lỗ ${formatVND(-difference)} so với số dư hiện tại (ghi khoản chi "Khác").`}
        </p>
      )}
      <div className="row-actions">
        <button type="submit" className="primary" disabled={price === null}>
          Cập nhật
        </button>
        <button type="button" onClick={onCancel}>
          Huỷ
        </button>
      </div>
    </form>
  );
}

type Selection = { id: string; mode: 'menu' | 'edit' | 'adjust' | 'gold' } | null;

export default function SourcesPage({ data, onChange, onStartTransaction }: Props) {
  const { confirm, toast } = useDialogs();
  const [selected, setSelected] = useState<Selection>(null);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  /** Runs a data change and shows validation errors instead of throwing. */
  function apply(change: () => AppData): boolean {
    try {
      onChange(change());
      setMessage(null);
      return true;
    } catch (error) {
      if (error instanceof ValidationError) {
        setMessage({ kind: 'error', text: error.message });
        return false;
      }
      throw error;
    }
  }

  async function handleRemove(source: Source) {
    const willArchive = data.transactions.some((t) => t.sourceId === source.id || t.toSourceId === source.id);
    const ok = await confirm({
      title: willArchive ? `Ẩn tài khoản "${source.name}"?` : `Xoá tài khoản "${source.name}"?`,
      message: willArchive
        ? 'Tài khoản này đã có giao dịch nên sẽ được ẩn đi, lịch sử vẫn giữ nguyên. Có thể hiện lại sau.'
        : undefined,
      confirmLabel: willArchive ? 'Ẩn tài khoản' : 'Xoá tài khoản',
      destructive: true,
    });
    if (!ok || !apply(() => removeSource(data, source.id).data)) return;
    setSelected(null);
    toast(willArchive ? `Đã ẩn "${source.name}"` : `Đã xoá "${source.name}"`);
  }

  const balances = accountBalances(data);
  const { netWorth, spendable, setAside, lentOut } = totals(data);
  const groups = groupedBalances(data);
  const active = activeSources(data);
  const sections = [
    { title: 'Dùng để chi tiêu', items: active.filter((s) => isSpendable(s)) },
    { title: 'Để dành & dự phòng', items: active.filter((s) => !isSpendable(s) && s.kind !== 'person') },
  ].map((section) => ({
    ...section,
    total: section.items.reduce((sum, s) => sum + balances[s.id], 0),
  }));
  const archived = data.sources.filter((s) => s.archived && s.kind !== 'person');

  function renderRow(source: Source) {
    const mode = selected?.id === source.id ? selected.mode : null;
    if (mode === 'edit') {
      return (
        <li key={source.id}>
          <SourceForm
            data={data}
            selfId={source.id}
            initial={source}
            submitLabel="Lưu"
            onSubmit={(input) => {
              if (apply(() => updateSource(data, source.id, input))) setSelected(null);
            }}
            onCancel={() => setSelected(null)}
          />
        </li>
      );
    }
    return (
      <li key={source.id} className={mode ? 'expanded' : ''}>
        <button
          type="button"
          className="list-row row-button"
          aria-expanded={mode !== null}
          onClick={() => setSelected(mode ? null : { id: source.id, mode: 'menu' })}
        >
          <SourceInfo data={data} source={source} balance={balances[source.id]} />
        </button>
        {mode === 'menu' && (
          <div className="row-menu">
            {isCredit(source.kind) && cardUsage(data, source).toTransfer > 0 && (
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const amount = cardUsage(data, source).toTransfer;
                  onChange(markCardTransfersDone(data, source.id));
                  setSelected(null);
                  toast(`Đã đánh dấu chuyển ${formatVND(amount)} vào ${source.name}`);
                }}
              >
                <Check size={16} aria-hidden="true" /> Đã chuyển {formatVND(cardUsage(data, source).toTransfer)}
              </button>
            )}
            {isCredit(source.kind) && cardUsage(data, source).toTransfer === 0 && cardUsage(data, source).used > 0 && (
              <button
                type="button"
                className="primary"
                onClick={() => {
                  // The closed statement when something is left on it, else everything owed.
                  const statement = statementInfo(data, source, todayISO());
                  const onStatement = statement && statement.remaining > 0;
                  onStartTransaction({
                    type: 'transfer',
                    amount: onStatement ? statement.remaining : cardUsage(data, source).used,
                    date: todayISO(),
                    categoryId: '',
                    sourceId:
                      source.paymentSourceId ?? data.sources.find((s) => !s.archived && s.kind === 'bank')?.id ?? '',
                    toSourceId: source.id,
                    note: onStatement
                      ? `Trả sao kê ${ddmm(statement.statementDate)}`
                      : /^thẻ/i.test(source.name)
                        ? `Trả ${source.name}`
                        : `Trả thẻ ${source.name}`,
                  });
                }}
              >
                <CreditCard size={16} aria-hidden="true" /> Trả thẻ
              </button>
            )}
            {source.gold && (
              <button type="button" className="primary" onClick={() => setSelected({ id: source.id, mode: 'gold' })}>
                <Coins size={16} aria-hidden="true" /> Cập nhật giá vàng
              </button>
            )}
            <button type="button" onClick={() => setSelected({ id: source.id, mode: 'adjust' })}>
              <RefreshCw size={16} aria-hidden="true" /> Cập nhật số dư thực tế
            </button>
            <button type="button" onClick={() => setSelected({ id: source.id, mode: 'edit' })}>
              <Pencil size={16} aria-hidden="true" /> Sửa
            </button>
            <button type="button" className="danger" onClick={() => handleRemove(source)}>
              <Trash2 size={16} aria-hidden="true" /> Xoá
            </button>
          </div>
        )}
        {mode === 'gold' && source.gold && (
          <GoldPriceForm
            chi={source.gold.chi}
            currentBalance={realBalance(data, source.id)}
            onSubmit={(price) => {
              if (apply(() => updateGoldPrice(data, source.id, price, todayISO()))) {
                setSelected(null);
                toast(`Đã cập nhật giá vàng "${source.name}"`);
              }
            }}
            onCancel={() => setSelected(null)}
          />
        )}
        {mode === 'adjust' && (
          <AdjustForm
            source={source}
            currentBalance={realBalance(data, source.id)}
            fresh={!hasTransactions(data, source.id)}
            onSubmit={(actual) => {
              if (apply(() => adjustBalance(data, source.id, actual, todayISO()))) {
                setSelected(null);
                toast(`Đã điều chỉnh số dư "${source.name}"`);
              }
            }}
            onCancel={() => setSelected(null)}
          />
        )}
      </li>
    );
  }

  return (
    <section>
      <div className="hero">
        <div className="hero-label">Tổng tài sản</div>
        <div className="hero-value">{formatVND(netWorth)}</div>
        <div className="hero-sub stats-hero-sub">
          <span>
            Có thể chi <strong>{formatVND(spendable)}</strong>
          </span>
          <span>
            Để dành &amp; dự phòng <strong>{formatVND(setAside)}</strong>
          </span>
          {lentOut > 0 && (
            <span>
              Đang cho vay <strong>{formatVND(lentOut)}</strong>
            </span>
          )}
        </div>
      </div>
      {groups.length > 0 && (
        <div className="group-lines muted">
          {groups.map((g) => (
            <span key={g.name}>
              {g.name} (gộp {g.count} tài khoản): <strong>{formatVND(g.total)}</strong>
            </span>
          ))}
        </div>
      )}

      {message && <p className={`message ${message.kind}`}>{message.text}</p>}

      {sections.map((section) =>
        section.items.length === 0 ? null : (
          <div key={section.title}>
            <h2 className="section-head">
              <span>{section.title}</span>
              <span className="section-total">{formatVND(section.total)}</span>
            </h2>
            <ul className="list">{section.items.map(renderRow)}</ul>
          </div>
        ),
      )}

      {adding ? (
        <div className="card">
          <h3 className="card-title">Thêm tài khoản</h3>
          <SourceForm
            data={data}
            initial={{ name: '', kind: 'bank', openingBalance: 0 }}
            submitLabel="Thêm"
            onSubmit={(input) => {
              if (apply(() => addSource(data, input))) setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        </div>
      ) : (
        <button type="button" className="block ghost" onClick={() => setAdding(true)}>
          <Plus size={18} aria-hidden="true" /> Thêm tài khoản
        </button>
      )}

      <GoalsSection data={data} onChange={onChange} onStartTransaction={onStartTransaction} />

      <DebtsSection data={data} onChange={onChange} onStartTransaction={onStartTransaction} />

      {archived.length > 0 && (
        <>
          <h3>Đã ẩn</h3>
          <ul className="list">
            {archived.map((source) => (
              <li key={source.id} className="list-row">
                <SourceInfo data={data} source={source} balance={balances[source.id]} />
                <button type="button" onClick={() => apply(() => restoreSource(data, source.id))}>
                  Hiện lại
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
