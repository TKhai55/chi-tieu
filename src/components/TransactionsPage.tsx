import { BellRing, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  categoryLabel,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  parentCategoryId,
} from '../categories';
import { formatDayHeading, todayISO } from '../dates';
import { ValidationError } from '../errors';
import { accountBalances, cardPot, coverFromReserve, transferLabel } from '../balances';
import { isCredit, isPerson, isSpendable } from '../sources';
import { paymentShortfall, topUpNeeds } from '../credit';
import { balancePlan, dailyExclusion, dayLimits, newlyCrossed, type DailyExclusion } from '../budget';
import { formatForeign } from '../currency';
import { formatCompactVND, formatVND } from '../format';
import { filterTransactions, sumByType, type TransactionFilter } from '../filters';
import { IconBadge, subcategoryIcon, TRANSFER_ICON } from '../icons';
import { formatPeriod, periodByKey, periodOf, salaryStartSuggestion, setPeriodStart } from '../periods';
import {
  addTransaction,
  autoCardPayment,
  deleteTransaction,
  groupByDate,
  restoreTransaction,
  withLinked,
  sortNewestFirst,
  updateTransaction,
  type TransactionInput,
} from '../transactions';
import { newId } from '../id';
import {
  dueOccurrences,
  occurrenceInput,
  recordOccurrence,
  ruleFromTransaction,
  skipOccurrence,
} from '../recurring';
import { markCardTransfersDone } from '../credit';
import {
  addPerson,
  debtReminders,
  debtMoveLabel,
  deletePerson,
  debtTransferLabel,
  recordDebtPayment,
  recordUnrecordedDebt,
  setPersonDue,
  splitBill,
  staleDebts,
} from '../debts';
import { paymentReminders, statementInfo } from '../statements';
import { addTemplate, copyAsInput, templateToInput } from '../templates';
import type { AppData, QuickTemplate, Transaction, TransactionType } from '../types';
import { useDialogs } from './Dialogs';
import CardDueCard from './CardDueCard';
import DebtDueCard from './DebtDueCard';
import DueCard from './DueCard';
import QuickBar from './QuickBar';
import QuickEntry from './QuickEntry';
import { openNewPerson, type QuickInput } from '../quickText';
import RangeBar from './RangeBar';
import { readRangeKind, resolveRange, saveRangeKind, type RangeState } from '../ranges';
import SummaryStrip from './SummaryStrip';
import SwipeRow from './SwipeRow';
import TopUpCard from './TopUpCard';
import TermDueCard from './TermDueCard';
import { maturingDeposits, renewDeposit, settleDeposit } from '../termDeposits';
import PeriodSummaryCard from './PeriodSummaryCard';
import { periodSummary } from '../periodSummary';
import TransactionForm, { NEW_PERSON, REPEAT_LABELS, type SubmitOptions } from './TransactionForm';

interface Props {
  data: AppData;
  /** Accepts an updater so delayed actions (undo, follow-up questions) apply to fresh data. */
  onChange: (next: AppData | ((current: AppData) => AppData)) => void;
  /** Open the add form with these values (set by the salary reminder), then call onPrefillUsed. */
  prefill?: TransactionInput | null;
  onPrefillUsed?: () => void;
}

type Filters = Omit<TransactionFilter, 'range' | 'query'>;

const TYPE_OPTIONS: { id: TransactionType | undefined; label: string }[] = [
  { id: undefined, label: 'Tất cả' },
  { id: 'expense', label: 'Chi' },
  { id: 'income', label: 'Thu' },
  { id: 'transfer', label: 'Chuyển' },
];

/** Why a row does not count toward the day's total (only on days with a day limit). */
const EXCLUSION_TAGS: Record<DailyExclusion, string> = {
  planned: 'đã dự tính',
  fixed: 'cố định',
  recurring: 'định kỳ',
  off_budget: 'ngoài budget',
  reserve: 'từ dự phòng',
  write_off: 'xoá nợ',
  installment: 'trả góp',
};

/** Days listed at a time in long ranges. */
const DAY_PAGE = 40;

/** Last chosen range kind on this device (a UI preference, not part of the backed-up data). */
const RANGE_KEY = 'expense-app:transactions-view';

type FormState =
  | { mode: 'closed' }
  /** occurrence: recording a recurring due date through the form (amount asked). */
  | { mode: 'add'; prefill?: TransactionInput; occurrence?: { ruleId: string; date: string } }
  | { mode: 'edit'; transaction: Transaction };

export default function TransactionsPage({ data, onChange, prefill, onPrefillUsed }: Props) {
  const { confirm, toast } = useDialogs();
  const [form, setForm] = useState<FormState>(() =>
    prefill ? { mode: 'add', prefill } : { mode: 'closed' },
  );

  // A reminder can ask for a prefilled form while this page is already open.
  useEffect(() => {
    if (!prefill) return;
    setForm({ mode: 'add', prefill });
    onPrefillUsed?.();
  }, [prefill, onPrefillUsed]);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<RangeState>(() => readRangeKind(RANGE_KEY));
  const chooseRange = (next: RangeState) => {
    setRange(next);
    saveRangeKind(RANGE_KEY, next);
  };
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [swipedId, setSwipedId] = useState<string | null>(null);

  const activeFilterCount = Object.values(filters).filter((v) => v !== undefined).length;

  function close() {
    setForm({ mode: 'closed' });
    setError(null);
  }

  /** After saving a salary that came early or late, offer to move the period start. */
  async function suggestSalaryPeriod(next: AppData, input: TransactionInput) {
    if (input.type !== 'income' || parentCategoryId(next, input.categoryId) !== 'salary') return;
    const suggestion = salaryStartSuggestion(next.settings, input.date);
    if (!suggestion) return;
    let settings: AppData['settings'];
    try {
      settings = setPeriodStart(next.settings, suggestion.key, suggestion.date);
    } catch {
      return;
    }
    const ok = await confirm({
      title: `Lương về ngày ${suggestion.date.slice(8)}/${suggestion.date.slice(5, 7)}`,
      message: `Tính kỳ mới từ ngày này? Kỳ sẽ là ${formatPeriod(periodByKey(settings, suggestion.key))}.`,
      confirmLabel: 'Tính từ ngày này',
      cancelLabel: 'Giữ như cũ',
    });
    if (!ok) return;
    onChange((current) => {
      try {
        return { ...current, settings: setPeriodStart(current.settings, suggestion.key, suggestion.date) };
      } catch {
        return current;
      }
    });
    toast('Đã đổi ngày bắt đầu kỳ');
  }

  /** Toast when a new expense pushes the period budget or a category limit past 80% or 100%. */
  function warnIfOverBudget(before: AppData, after: AppData, input: TransactionInput) {
    if (input.type !== 'expense') return;
    if (after.budget.mode === 'balance' && input.date === todayISO()) {
      const was = balancePlan(before, input.date);
      const now = balancePlan(after, input.date);
      if (was && now && was.weekRemaining >= 0 && now.weekRemaining < 0) {
        toast(`Tuần này đã lố ${formatVND(-now.weekRemaining)}, các tuần sau sẽ tự giảm bớt`);
        return;
      }
    }
    const crossed = newlyCrossed(before, after, periodOf(after.settings, input.date));
    const worst = crossed.find((c) => c.status === 'over') ?? crossed[0];
    if (!worst) return;
    const name = worst.categoryId ? `Hạn mức ${categoryLabel(after, worst.categoryId)}` : 'Budget kỳ này';
    toast(
      worst.status === 'over'
        ? `${name} đã vượt: ${formatVND(worst.spent)} / ${formatVND(worst.limit)}`
        : `${name} đã dùng ${Math.round((worst.spent / worst.limit) * 100)}%`,
    );
  }

  /** Lending / borrowing to someone typed in the form: create their debt book first. */
  function withDebtPerson(base: AppData, input: TransactionInput, debt: SubmitOptions['debt']) {
    if (!debt) return { next: base, input, personId: null };
    if (debt.personId !== NEW_PERSON) {
      if (!debt.personId) throw new ValidationError('Chọn người vay / cho vay.');
      return { next: base, input, personId: debt.personId };
    }
    const id = newId();
    const next = addPerson(base, { name: debt.newPersonName ?? '', owed: 0 }, id);
    const swap = (v?: string) => (v === NEW_PERSON ? id : v);
    return { next, input: { ...input, sourceId: swap(input.sourceId)!, toSourceId: swap(input.toSourceId) }, personId: id };
  }

  function handleSubmit(rawInput: TransactionInput, options: SubmitOptions) {
    try {
      const prepared = withDebtPerson(data, rawInput, options.debt);
      const input = prepared.input;
      let next = prepared.next;
      const debt = options.debt;
      if (form.mode === 'edit') {
        // A payment once saved as a loan, now marked as repaying an older debt: add that debt.
        if (prepared.personId && debt && (debt.action === 'repay' || debt.action === 'collect')) {
          next = recordUnrecordedDebt(next, prepared.personId, debt.action, input.amount, form.transaction.id);
        }
        next = updateTransaction(next, form.transaction.id, input);
      } else if (options.split) {
        if (!options.split.balanced) throw new ValidationError('Tổng các phần chưa bằng số tiền của hoá đơn.');
        // New names become debt books first, then the bill is split between everyone.
        const shares = options.split.parts.map((part) => {
          if (part.personId) return { personId: part.personId, amount: part.amount };
          const id = newId();
          next = addPerson(next, { name: part.newName ?? '', owed: 0 }, id);
          return { personId: id, amount: part.amount };
        });
        next = splitBill(next, input, options.split.myShare, shares);
        toast(`Đã chia bill: phần của bạn ${formatVND(options.split.myShare)}, ${shares.length} người nợ bạn`);
      } else if (
        form.mode === 'add' &&
        !form.occurrence &&
        prepared.personId &&
        debt &&
        (debt.action === 'repay' || debt.action === 'collect')
      ) {
        // Paying more than the book shows: an older debt, or interest (the form asks which).
        next = recordDebtPayment(next, input, prepared.personId, debt.action, debt.excess ?? 'old_debt');
      } else {
        const id = newId();
        next =
          form.mode === 'add' && form.occurrence
            ? recordOccurrence(next, form.occurrence.ruleId, form.occurrence.date, input)
            : addTransaction(next, input, id);
        if (options.repeat) {
          const saved = next.transactions.find((t) => t.id === id);
          if (saved) next = ruleFromTransaction(next, saved, options.repeat);
        }
        if (options.saveTemplate) {
          const { date: _date, ...template } = input;
          next = addTemplate(next, template);
        }
      }
      if (prepared.personId && options.debt?.dueDate) next = setPersonDue(next, prepared.personId, options.debt.dueDate);
      onChange(next);
      if (form.mode === 'add' && !options.split) {
        if (options.repeat) {
          toast(`Đã ghi và tạo khoản lặp lại ${REPEAT_LABELS[options.repeat]} (Cài đặt → Định kỳ)`);
        } else if (!noteCardPayment(next, input)) {
          warnIfOverBudget(data, next, input);
        }
        void suggestSalaryPeriod(next, input);
      }
      close();
    } catch (e) {
      if (e instanceof ValidationError) setError(e.message);
      else throw e;
    }
  }

  /** One tap on a quick template: record it for today, or ask the amount if it has none. */
  function recordTemplate(template: QuickTemplate) {
    const input = templateToInput(template, todayISO());
    if (template.amount <= 0) {
      setError(null);
      setForm({ mode: 'add', prefill: input });
      return;
    }
    try {
      const id = newId();
      const next = addTransaction(data, input, id);
      onChange(next);
      if (!noteCardPayment(next, input)) {
        toast({
          text: `Đã ghi ${template.label}`,
          actionLabel: 'Hoàn tác',
          onAction: () => onChange((current) => deleteTransaction(current, id)),
        });
      }
    } catch (e) {
      if (e instanceof ValidationError) toast(e.message);
      else throw e;
    }
  }

  /** A typed line, as understood: recorded at once, with undo (a new debt book goes too). */
  function recordQuick(quick: QuickInput) {
    try {
      const id = newId();
      const personId = newId();
      const { data: base, input } = openNewPerson(data, quick, personId);
      const next = addTransaction(base, input, id);
      onChange(next);
      const payer = base.sources.find((s) => s.id === input.sourceId);
      if (!noteCardPayment(next, input)) {
        toast({
          text: `Đã ghi ${debtMoveLabel(base, input) ?? categoryLabel(base, input.categoryId)} ${formatVND(input.amount)}${
            payer?.kind === 'person' && input.type === 'expense' ? `, ${payer.name} trả hộ` : ''
          }`,
          actionLabel: 'Hoàn tác',
          onAction: () =>
            onChange((current) => (quick.newPerson ? deletePerson(current, personId) : deleteTransaction(current, id))),
        });
      }
    } catch (e) {
      if (e instanceof ValidationError) toast(e.message);
      else throw e;
    }
  }

  async function handleDelete(transaction: Transaction) {
    const ok = await confirm({
      title: 'Xoá giao dịch này?',
      message: `${transaction.type === 'transfer' ? 'Chuyển tiền' : categoryLabel(data, transaction.categoryId)} · ${formatVND(transaction.amount)}`,
      confirmLabel: 'Xoá giao dịch',
      destructive: true,
    });
    if (!ok) return;
    deleteWithUndo(transaction);
    close();
  }

  function deleteWithUndo(transaction: Transaction) {
    // A card expense takes its automatic card payment with it; undo brings both back.
    const removed = withLinked(data, transaction.id);
    onChange((current) => deleteTransaction(current, transaction.id));
    setSwipedId(null);
    toast({
      text: removed.length > 1 ? 'Đã xoá giao dịch và lần chuyển trả thẻ đi kèm' : 'Đã xoá giao dịch',
      actionLabel: 'Hoàn tác',
      onAction: () =>
        onChange((current) =>
          removed.reduce((acc, r) => restoreTransaction(acc, r.transaction, r.index), current),
        ),
    });
  }

  /** After a card expense: say what happened to the paying account, or that it is short. */
  function noteCardPayment(after: AppData, input: TransactionInput): boolean {
    if (input.type !== 'expense') return false;
    const card = after.sources.find((s) => s.id === input.sourceId);
    if (!card?.paymentSourceId) return false;
    const payer = after.sources.find((s) => s.id === card.paymentSourceId);
    if (!payer) return false;
    const short = paymentShortfall(after, payer.id);
    if (short > 0) {
      toast(
        cardPot(after, payer.id)
          ? `Nhớ chuyển ${formatVND(short)} vào ${payer.name} để trả ${card.name}`
          : `${payer.name} còn thiếu ${formatVND(short)} để trả ${card.name}`,
      );
    } else if (autoCardPayment(after, input)) {
      toast(`Đã ghi chuyển ${formatVND(input.amount)} từ ${payer.name} sang ${card.name} (chờ chuyển thật)`);
    } else {
      toast(`Đã giữ ${formatVND(input.amount)} trong ${payer.name} để trả ${card.name}`);
    }
    return true;
  }

  function clearFilters() {
    setFilters({});
    setQuery('');
  }

  const sourceName = (id: string) => data.sources.find((s) => s.id === id)?.name ?? '?';
  const due = useMemo(() => dueOccurrences(data, todayISO()), [data]);
  // Worked out again only when the data, range or filters change (not on every keystroke elsewhere).
  const visible = useMemo(
    () => filterTransactions(data, { ...filters, query, range: resolveRange(data.settings, range) ?? undefined }),
    [data, filters, query, range],
  );
  const { income, expense } = useMemo(() => sumByType(visible), [visible]);
  const groups = useMemo(() => groupByDate(sortNewestFirst(visible)), [visible]);
  // Long ranges ("Tất cả", a year) list days a page at a time, so the page stays quick.
  const [dayCount, setDayCount] = useState(DAY_PAGE);
  useEffect(() => setDayCount(DAY_PAGE), [range, filters, query]);
  const shownGroups = groups.slice(0, dayCount);
  // Days whose day-to-day spending went over that day's share of the week (only the days shown).
  const limits = useMemo(() => dayLimits(data, shownGroups.map((g) => g.date)), [data, groups, dayCount]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtering = activeFilterCount > 0 || query.trim() !== '';

  // Agreed payback dates coming up, then debts with no date left alone for a month.
  const debtDue = useMemo(
    () => [
      ...debtReminders(data, todayISO()),
      ...staleDebts(data, todayISO()).map((r) => ({ person: r.person, balance: r.balance, daysLeft: 0, staleDays: r.days })),
    ],
    [data],
  );
  const cardDue = useMemo(() => paymentReminders(data, todayISO()), [data]);
  const topUps = useMemo(() => topUpNeeds(data), [data]);
  const deposits = useMemo(() => maturingDeposits(data, todayISO()), [data]);
  const summary = useMemo(() => periodSummary(data, todayISO()), [data]);

  // The form replaces the list (after every hook above, which must always run).
  if (form.mode !== 'closed') {
    const editing = form.mode === 'edit' ? form.transaction : undefined;
    return (
      <TransactionForm
        key={editing?.id ?? 'new'}
        data={data}
        editing={editing}
        prefill={form.mode === 'add' ? form.prefill : undefined}
        hideRepeat={form.mode === 'add' && !!form.occurrence}
        error={error}
        onSubmit={handleSubmit}
        onDelete={editing ? () => handleDelete(editing) : undefined}
        onRepeat={
          // Not for something already recurring, nor an automatic card payment.
          editing && !editing.recurringId && !editing.linkedExpenseId
            ? () => {
                try {
                  onChange(ruleFromTransaction(data, editing));
                  close();
                  toast(`Đã tạo khoản định kỳ ngày ${Number(editing.date.slice(8))} hằng tháng. Chỉnh ở Cài đặt → Định kỳ.`);
                } catch (e) {
                  if (e instanceof ValidationError) toast(e.message);
                  else throw e;
                }
              }
            : undefined
        }
        onDuplicate={
          editing
            ? () => {
                setError(null);
                setForm({ mode: 'add', prefill: copyAsInput(editing, todayISO()) });
              }
            : undefined
        }
        onCancel={close}
      />
    );
  }

  return (
    <section>
      <div className="summary-sticky">
        <SummaryStrip data={data} />
      </div>

      {summary && <PeriodSummaryCard data={data} summary={summary} />}

      {(debtDue.length > 0 || cardDue.length > 0 || topUps.length > 0 || deposits.length > 0 || due.length > 0) && (
        <div className="card due-card">
          <h3 className="card-title">
            <BellRing size={18} aria-hidden="true" /> Cần xử lý ({debtDue.length + cardDue.length + topUps.length + deposits.length + due.length})
          </h3>
          <DebtDueCard
            reminders={debtDue}
            onSettle={(person, balance) => {
              const own =
                data.sources.find((s) => !s.archived && s.kind === 'bank') ??
                data.sources.find((s) => !s.archived && s.kind !== 'person');
              setError(null);
              setForm({
                mode: 'add',
                prefill: {
                  type: 'transfer',
                  amount: Math.abs(balance),
                  date: todayISO(),
                  categoryId: '',
                  sourceId: balance > 0 ? person.id : (own?.id ?? ''),
                  toSourceId: balance > 0 ? (own?.id ?? '') : person.id,
                  note: balance > 0 ? `${person.name} trả nợ` : `Trả nợ ${person.name}`,
                },
              });
            }}
          />

          <TermDueCard
            deposits={deposits}
            onRenew={(d) => {
              onChange((current) => renewDeposit(current, d.account.id, todayISO()));
              toast(`Đã tái tục ${d.account.name}, lãi ${formatVND(d.interest)} cộng vào sổ`);
            }}
            onSettle={(d) => {
              onChange((current) => settleDeposit(current, d.account.id, todayISO()));
              // Then move the money out (where to is the user's choice).
              const to =
                data.sources.find((s) => !s.archived && s.kind === 'bank' && isSpendable(s)) ??
                data.sources.find((s) => !s.archived && isSpendable(s) && !isCredit(s.kind));
              setError(null);
              setForm({
                mode: 'add',
                prefill: {
                  type: 'transfer',
                  amount: d.principal + d.interest,
                  date: todayISO(),
                  categoryId: '',
                  sourceId: d.account.id,
                  toSourceId: to?.id ?? '',
                  note: `Tất toán ${d.account.name}`,
                },
              });
            }}
          />

          <TopUpCard
            needs={topUps}
            onCover={({ payer, cards }) => {
              const covered = coverFromReserve(data, payer.id);
              if (covered.ids.length === 0) return;
              const ids = new Set(covered.ids);
              onChange((current) => coverFromReserve(current, payer.id).data);
              toast({
                text: `Đã ghi ${formatVND(covered.amount)} quẹt ${cards.map((c) => c.name).join(', ')} là trả bằng tiền dự phòng trong ${payer.name}`,
                actionLabel: 'Hoàn tác',
                onAction: () =>
                  onChange((current) => ({
                    ...current,
                    transactions: current.transactions.map((t) => (ids.has(t.id) ? { ...t, fromReserve: undefined } : t)),
                  })),
              });
            }}
            onTopUp={({ payer, cards, short, from }) => {
              // Last account used to fill this one, else the fullest other spending account.
              const balances = accountBalances(data);
              const source =
                from ??
                data.sources
                  .filter((s) => !s.archived && s.id !== payer.id && !isCredit(s.kind) && isSpendable(s))
                  .sort((a, b) => balances[b.id] - balances[a.id])[0];
              setError(null);
              setForm({
                mode: 'add',
                prefill: {
                  type: 'transfer',
                  amount: short,
                  date: todayISO(),
                  categoryId: '',
                  sourceId: source?.id ?? '',
                  toSourceId: payer.id,
                  note: `Để trả ${cards.map((c) => c.name).join(', ')}`,
                },
              });
            }}
          />

          <CardDueCard
            reminders={cardDue}
            onPay={(card, info) => {
              // Auto-mode cards already recorded their payments as pending: confirm those
              // first instead of recording the same money twice.
              let base = data;
              let remaining = info.remaining;
              if (data.transactions.some((t) => t.pending && t.toSourceId === card.id && t.date <= info.statementDate)) {
                base = markCardTransfersDone(data, card.id, info.statementDate);
                remaining = statementInfo(base, card, todayISO())?.remaining ?? 0;
                onChange(base);
                if (remaining === 0) {
                  toast(`Đã đánh dấu đã chuyển trả ${card.name}`);
                  return;
                }
              }
              const payer =
                data.sources.find((s) => s.id === card.paymentSourceId && !s.archived) ??
                data.sources.find((s) => s.kind === 'bank' && !s.archived);
              setError(null);
              setForm({
                mode: 'add',
                prefill: {
                  type: 'transfer',
                  amount: remaining,
                  date: todayISO(),
                  categoryId: '',
                  sourceId: payer?.id ?? '',
                  toSourceId: card.id,
                  note: `Trả sao kê ${info.statementDate.slice(8)}/${info.statementDate.slice(5, 7)}`,
                },
              });
            }}
          />

          <DueCard
            data={data}
            due={due}
            onRecord={(o) => {
              if (o.rule.estimated) {
                setError(null);
                setForm({
                  mode: 'add',
                  prefill: { ...occurrenceInput(o), amount: 0 },
                  occurrence: { ruleId: o.rule.id, date: o.date },
                });
                return;
              }
              try {
                const id = newId();
                onChange(recordOccurrence(data, o.rule.id, o.date, occurrenceInput(o), id));
                toast({
                  text: `Đã ghi ${o.rule.label}`,
                  actionLabel: 'Hoàn tác',
                  onAction: () => onChange((current) => deleteTransaction(current, id)),
                });
              } catch (e) {
                if (e instanceof ValidationError) toast(e.message);
                else throw e;
              }
            }}
            onSkip={(o) => {
              onChange(skipOccurrence(data, o.rule.id, o.date));
              toast(`Đã bỏ qua ${o.rule.label} ngày ${o.date.slice(8)}/${o.date.slice(5, 7)}`);
            }}
          />
        </div>
      )}

      <RangeBar
        settings={data.settings}
        state={range}
        onChange={chooseRange}
        totals={{ income, expense }}
        onSettingsChange={(settings) => onChange({ ...data, settings })}
      />

      <div className="search-row">
        <label className="search-box">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            placeholder="Tìm ghi chú, danh mục, số tiền…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          type="button"
          className={`icon-button filter-button ${activeFilterCount ? 'active' : ''}`}
          aria-label="Bộ lọc"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <SlidersHorizontal size={18} />
          {activeFilterCount > 0 && <span className="badge">{activeFilterCount}</span>}
        </button>
      </div>

      {filtersOpen && (
        <div className="card filter-panel">
          <div className="segmented" role="group" aria-label="Loại giao dịch">
            {TYPE_OPTIONS.map((o) => (
              <button
                key={o.label}
                type="button"
                className={filters.type === o.id ? 'active' : ''}
                onClick={() => setFilters({ ...filters, type: o.id })}
              >
                {o.label}
              </button>
            ))}
          </div>
          <label>
            Danh mục
            <select
              value={filters.categoryId ?? ''}
              onChange={(e) => setFilters({ ...filters, categoryId: e.target.value || undefined })}
            >
              <option value="">Tất cả danh mục</option>
              <optgroup label="Chi">
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Thu">
                {INCOME_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <label>
            Tài khoản
            <select
              value={filters.sourceId ?? ''}
              onChange={(e) => setFilters({ ...filters, sourceId: e.target.value || undefined })}
            >
              <option value="">Tất cả tài khoản</option>
              {data.sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.archived ? ' (đã ẩn)' : ''}
                </option>
              ))}
            </select>
          </label>
          {data.events.length > 0 && (
            <label>
              Sự kiện
              <select
                value={filters.eventId ?? ''}
                onChange={(e) => {
                  setFilters({ ...filters, eventId: e.target.value || undefined });
                  // An event can span periods: show all of it (not remembered as the usual view).
                  if (e.target.value) setRange({ kind: 'all', anchor: todayISO() });
                }}
              >
                <option value="">Tất cả</option>
                {data.events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {filtering && (
            <button type="button" onClick={clearFilters}>
              <X size={16} aria-hidden="true" /> Xoá bộ lọc
            </button>
          )}
        </div>
      )}

      <button type="button" className="fab" aria-label="Thêm giao dịch" onClick={() => setForm({ mode: 'add' })}>
        <Plus size={28} aria-hidden="true" />
      </button>

      <QuickEntry
        data={data}
        onRecord={recordQuick}
        onEdit={(input) => {
          setError(null);
          setForm({ mode: 'add', prefill: input });
        }}
      />

      <QuickBar
        data={data}
        onUse={recordTemplate}
        onAddSuggestion={(input) => {
          try {
            onChange((current) => addTemplate(current, input));
            toast(`Đã thêm mẫu "${input.label}". Bấm vào mẫu để ghi nhanh.`);
          } catch (e) {
            if (e instanceof ValidationError) toast(e.message);
            else throw e;
          }
        }}
      />

      {groups.length === 0 && (
        <p className="muted empty">
          {filtering
            ? 'Không có giao dịch nào khớp bộ lọc.'
            : 'Chưa có giao dịch nào trong khoảng này.'}
        </p>
      )}

      {shownGroups.map((group) => {
        const day = sumByType(group.items);
        const limit = limits.get(group.date);
        return (
          <div key={group.date} className="day-group">
            <h3 className="day-heading">
              <span>{formatDayHeading(group.date)}</span>
              <span className="day-total">
                {day.income > 0 && <span className="text-good">+{formatVND(day.income)}</span>}
                {limit ? (
                  // Day-to-day spending against the day's share of the week.
                  <span className={limit.over ? 'text-danger' : undefined}>
                    {limit.spent > 0 ? `−${formatVND(limit.spent)}` : formatVND(0)}
                    <span className="day-limit"> / {formatCompactVND(Math.max(limit.limit, 0))}</span>
                  </span>
                ) : (
                  day.expense > 0 && <span>−{formatVND(day.expense)}</span>
                )}
              </span>
            </h3>
            <ul className="list">
              {group.items.map((t) => (
                <li key={t.id}>
                  <SwipeRow
                    open={swipedId === t.id}
                    onOpenChange={(open) => setSwipedId(open ? t.id : null)}
                    onDelete={() => deleteWithUndo(t)}
                    onTap={() => {
                      if (swipedId) setSwipedId(null);
                      else setForm({ mode: 'edit', transaction: t });
                    }}
                  >
                    <button type="button" className="list-row row-button">
                      <IconBadge style={t.type === 'transfer' ? TRANSFER_ICON : subcategoryIcon(t.categoryId, parentCategoryId(data, t.categoryId))} />
                      <div className="row-main">
                        <div>
                          {t.type === 'transfer'
                            ? (debtTransferLabel(data, t) ?? transferLabel(data, t))
                            : categoryLabel(data, t.categoryId)}
                          {limit && dailyExclusion(data, t) && (
                            <span className="daily-tag">{EXCLUSION_TAGS[dailyExclusion(data, t)!]}</span>
                          )}
                        </div>
                        <div className="muted">
                          {t.type === 'transfer'
                            ? `${sourceName(t.sourceId)} → ${sourceName(t.toSourceId ?? '')}`
                            : sourceName(t.sourceId)}
                          {t.type === 'expense' && isPerson({ kind: data.sources.find((s) => s.id === t.sourceId)?.kind ?? 'cash' }) && ' trả hộ'}
                          {t.note && ` · ${t.note}`}
                          {t.foreign && ` · ${formatForeign(t.foreign)}`}
                          {t.installment && t.installment.months > 1 && ` · góp ${t.installment.months} kỳ`}
                          {t.eventId && ` · ${data.events.find((e) => e.id === t.eventId)?.name ?? ''}`}
                          {t.pending && <span className="pending-tag">chờ chuyển</span>}
                        </div>
                      </div>
                      <div className={`amount ${t.type}`}>
                        {t.type === 'expense' ? '−' : t.type === 'income' ? '+' : ''}
                        {formatVND(t.amount)}
                      </div>
                    </button>
                  </SwipeRow>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {groups.length > shownGroups.length && (
        <button type="button" className="block ghost more-days" onClick={() => setDayCount((n) => n + DAY_PAGE)}>
          Xem thêm {Math.min(DAY_PAGE, groups.length - shownGroups.length)} ngày (còn {groups.length - shownGroups.length})
        </button>
      )}
    </section>
  );
}
