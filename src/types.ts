export type TransactionType = 'expense' | 'income' | 'transfer';

export interface Transaction {
  id: string;
  type: TransactionType;
  /** Integer amount in VND, always > 0. */
  amount: number;
  /** Local date, YYYY-MM-DD. */
  date: string;
  /** Top-level category or subcategory id; empty for transfers. */
  categoryId: string;
  /** Account the money leaves (expense, transfer) or enters (income). */
  sourceId: string;
  /** Transfers only: account the money goes to. */
  toSourceId?: string;
  note: string;
  /** Transfers made automatically to pay a card: the card expense they cover. */
  linkedExpenseId?: string;
  /** An automatic card payment that has not been made in real life yet. */
  pending?: boolean;
  /** Recorded from a recurring item: which one, and for which due date. */
  recurringId?: string;
  recurringDate?: string;
  /** A statement fee added automatically: "<cardId>:<statement date>". */
  feeFor?: string;
  /** The trip / event this spending belongs to. */
  eventId?: string;
  /** A card purchase paid out of the savings in the account that pays the card (nothing to move in for it). */
  fromReserve?: boolean;
  /** A debt let go (no money moved): kept out of day-to-day spending. */
  writeOff?: boolean;
  /** A card purchase converted to monthly instalments, billed one part per statement. */
  installment?: Installment;
  /** Spent or received in another currency: what was paid there and the rate used for `amount`. */
  foreign?: ForeignAmount;
}

export interface ForeignAmount {
  /** ISO code, e.g. JPY. */
  currency: string;
  /** In that currency; may have decimals (12.5 USD). */
  amount: number;
  /** VND for one unit; `amount` (VND) = round(foreign amount × rate). */
  rate: number;
}

export interface TermDeposit {
  start: string;
  months: number;
  /** Yearly interest rate in percent, e.g. 5.2. */
  rate: number;
}

export interface Installment {
  months: number;
  /** Fixed fee billed with each part (0 or missing: none). */
  feePerMonth?: number;
  /** How many monthly fees were recorded already (so a deleted one is not added again). */
  feesCharged?: number;
}

/** A trip or occasion whose spending is tracked together ("Đà Lạt 12/2026", "Tết"). */
export interface SpendingEvent {
  id: string;
  name: string;
  startDate: string;
  /** Inclusive; empty = open-ended until closed. */
  endDate?: string;
  /** Optional spending cap for the whole event. */
  budget?: number;
  closed?: boolean;
}

export type RecurrenceSchedule =
  /** Day of month (clamped to short months), every `everyMonths` months from the start. */
  | { kind: 'monthly'; day: number; everyMonths: number }
  /** Day of week, 0 = Sunday. */
  | { kind: 'weekly'; weekday: number };

/** Something paid or received on a schedule: rent, bills, subscriptions, salary. */
export interface RecurringRule {
  id: string;
  label: string;
  type: TransactionType;
  amount: number;
  /** Varies each time (electricity): the amount is asked when recording. */
  estimated: boolean;
  categoryId: string;
  sourceId: string;
  toSourceId?: string;
  note: string;
  schedule: RecurrenceSchedule;
  /** First possible due date. */
  startDate: string;
  /** Due dates the user chose to skip. */
  skipped: string[];
  paused?: boolean;
}

/** What happens to the paying account when a card is used. */
export type CardPayMode = 'auto' | 'reserve';

export type SourceKind =
  | 'cash'
  | 'bank'
  | 'ewallet'
  | 'savings'
  | 'investment'
  | 'credit_card'
  | 'paylater'
  /** A person you lend to or borrow from: positive = they owe you, negative = you owe them. */
  | 'person';

export interface Source {
  id: string;
  name: string;
  kind: SourceKind;
  /** Balance when the account was added to the app; negative = debt (credit card, pay-later). */
  openingBalance: number;
  /**
   * Whether its money is for day-to-day spending. Unset = default for its kind
   * (off for savings and investments). Turn off for an emergency-reserve account.
   */
  spendable?: boolean;
  /** Hidden from pickers but kept because transactions still reference it. */
  archived?: boolean;
  /** Savings only: a term deposit (start date, length, yearly interest in %). */
  term?: TermDeposit;
  /** Credit card / pay-later only: the limit. */
  creditLimit?: number;
  /** Credit card / pay-later only: the account the card is paid from. */
  paymentSourceId?: string;
  /**
   * Credit card / pay-later only, with a paying account:
   * auto = each card expense records a transfer from the paying account (default),
   * reserve = the money stays there but is shown as held for the card.
   */
  cardPayMode?: CardPayMode;
  /** Credit only: day of month the statement closes (clamped to short months). */
  statementDay?: number;
  /** Credit only: day of the following month the statement must be paid by. */
  dueDay?: number;
  /** Credit only: fee per statement period, charged only when the card was used (MoMo pay-later). */
  periodFee?: number;
  /** Statement dates whose fee was already handled (charged, or deleted by the user). */
  feeCharged?: string[];
  /** Person only: the date agreed for paying back. */
  dueDate?: string;
  /** Investment only: gold held, valued at the last price entered. */
  gold?: GoldHolding;
}

/** Gold in an investment account; its balance follows quantity × the price last entered. */
export interface GoldHolding {
  /** Quantity in chỉ (10 chỉ = 1 lượng). */
  chi: number;
  /** Buy-back price per lượng when last updated. */
  price?: number;
  priceDate?: string;
}

/** User-editable second-level category under a built-in top-level one. */
export interface Subcategory {
  id: string;
  parentId: string;
  label: string;
  /** Hidden from pickers but kept because transactions still reference it. */
  hidden?: boolean;
}

export interface Settings {
  /** Day of month a spending period starts (e.g. salary day). 1–28. */
  periodStartDay: number;
  /** Per-period start date overrides, keyed by period key (YYYY-MM) -> YYYY-MM-DD. */
  periodStartOverrides: Record<string, string>;
  /** ISO timestamp of the last exported backup. */
  lastBackupAt?: string;
  /**
   * First day the user tracked spending (YYYY-MM-DD). Days before it have no records,
   * so weekly allowances and forecasts must not treat them as "spent nothing".
   */
  trackingStart?: string;
  /** When payday falls on a weekend or holiday, salary usually arrives: */
  paydayShift: PaydayShift;
  /** The first-run screen was completed or skipped. */
  onboarded?: boolean;
  /** The "Bắt đầu" checklist: hidden for good, or items the user marked as done. */
  starter?: { hidden?: boolean; done?: string[] };
}

export type PaydayShift = 'before' | 'after' | 'none';

export type BudgetGroup = 'flexible' | 'fixed' | 'off_budget';

/** One budget reused every period; only the "done" ticks are per period. */
export interface BudgetSettings {
  /**
   * balance: money on hand minus planned payments, spread over the weeks until payday.
   * period: a total per salary period (fixed + flexible).
   * weekly: a flexible amount per week; the period's flexible money is that × days / 7.
   */
  mode: 'balance' | 'period' | 'weekly';
  /** Planned spending per period, excluding off-budget one-offs. 0 = not set. (period mode) */
  total: number;
  /** Day-to-day spending per week, excluding fixed costs. 0 = not set. (weekly mode) */
  weeklyFlexible: number;
  /** Planned amounts repeated every period, keyed by category or subcategory id. */
  fixedEstimates: Record<string, number>;
  /** Planned amounts for one period only: period key -> category id -> amount. */
  periodEstimates: Record<string, Record<string, number>>;
  /**
   * How a partial week's share is worked out (balance mode):
   * auto = learned from the last weeks' spending, equal = by number of days,
   * custom = weekendShare of a week's money falls on Saturday + Sunday.
   */
  dayWeighting: 'auto' | 'equal' | 'custom';
  /** 0–1, used when dayWeighting is custom. */
  weekendShare: number;
  /** Fixed items ticked as fully paid, per period key. */
  fixedDone: Record<string, string[]>;
  /** Optional spending limits per top-level category. */
  categoryLimits: Record<string, number>;
  /** User choice of budget group per category or subcategory id. */
  groupOverrides: Record<string, BudgetGroup>;
  /** Total for one specific period (key YYYY-MM), e.g. a short first period. */
  totalOverrides: Record<string, number>;
}

/** A saved shortcut for a transaction entered often ("Cà phê 45k · MoMo"). */
export interface QuickTemplate {
  id: string;
  label: string;
  type: TransactionType;
  /** 0 = ask for the amount each time. */
  amount: number;
  categoryId: string;
  sourceId: string;
  toSourceId?: string;
  note: string;
}

export interface AppData {
  version: 2;
  transactions: Transaction[];
  sources: Source[];
  subcategories: Subcategory[];
  settings: Settings;
  budget: BudgetSettings;
  templates: QuickTemplate[];
  recurring: RecurringRule[];
  events: SpendingEvent[];
  goals: SavingsGoal[];
}

/** Something to save up for ("Laptop 30tr trước 06/2027"). */
export interface SavingsGoal {
  id: string;
  name: string;
  target: number;
  /** Save by this date; without it there is no per-payday amount. */
  deadline?: string;
  /** Progress follows this account's balance… */
  sourceId?: string;
  /** …or, without an account, an amount updated by hand. */
  saved: number;
  done?: boolean;
}
