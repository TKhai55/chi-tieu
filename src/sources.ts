import { MAX_AMOUNT } from './amount';
import { ValidationError } from './errors';
import { newId } from './id';
import type { AppData, CardPayMode, Source, SourceKind, TermDeposit } from './types';

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  cash: 'Tiền mặt',
  bank: 'Tài khoản ngân hàng',
  ewallet: 'Ví điện tử',
  savings: 'Tiết kiệm',
  investment: 'Đầu tư (vàng, chứng khoán…)',
  credit_card: 'Thẻ tín dụng',
  paylater: 'Ví trả sau',
  person: 'Sổ nợ',
};

export interface SourceInput {
  name: string;
  kind: SourceKind;
  openingBalance: number;
  /** Omitted = default for the kind. */
  spendable?: boolean;
  /** Credit kinds only. */
  creditLimit?: number;
  paymentSourceId?: string;
  cardPayMode?: CardPayMode;
  statementDay?: number;
  dueDay?: number;
  periodFee?: number;
  /** Savings only. */
  term?: TermDeposit;
  /** Investment only: gold quantity in chỉ (the price is kept from before). */
  gold?: { chi: number };
}

export function defaultSpendable(kind: SourceKind): boolean {
  return kind !== 'savings' && kind !== 'investment' && kind !== 'person';
}

export function isPerson(source: Pick<Source, 'kind'>): boolean {
  return source.kind === 'person';
}

/**
 * How a card's spending reaches its paying account. "reserve" (the default) keeps the money
 * in that account shown as held; "auto" records a pending transfer for each card expense.
 */
export function cardPayMode(card: Pick<Source, 'cardPayMode'>): CardPayMode {
  return card.cardPayMode ?? 'reserve';
}

export function isSpendable(source: Pick<Source, 'kind' | 'spendable'>): boolean {
  return source.spendable ?? defaultSpendable(source.kind);
}

/** "VCB – Dự phòng" -> "VCB": accounts sharing this name are one real account split in two. */
export function baseName(name: string): string {
  return name.split(/\s+[–—-]\s+/)[0].trim();
}

/** Credit-type accounts hold debt: their balance is entered as a positive "amount owed". */
export function isCredit(kind: SourceKind): boolean {
  return kind === 'credit_card' || kind === 'paylater';
}

/**
 * The account that pays a card when it is not for spending (a reserve that also pays the card),
 * else null: card spending can then be paid out of its savings.
 */
export function cardReserve(data: AppData, cardId: string): Source | null {
  const card = data.sources.find((s) => s.id === cardId);
  if (!card || !isCredit(card.kind) || !card.paymentSourceId) return null;
  const payer = data.sources.find((s) => s.id === card.paymentSourceId);
  if (!payer || payer.archived || isSpendable(payer) || isCredit(payer.kind) || payer.kind === 'person') return null;
  return payer;
}

export function activeSources(data: AppData): Source[] {
  return data.sources.filter((s) => !s.archived);
}

function validate(data: AppData, input: SourceInput, ignoreId?: string): SourceInput {
  const name = input.name.trim();
  if (!name) throw new ValidationError('Tên tài khoản không được để trống.');
  const duplicate = activeSources(data).some(
    (s) => s.id !== ignoreId && s.name.toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) throw new ValidationError(`Đã có tài khoản tên "${name}".`);
  if (!Number.isInteger(input.openingBalance) || Math.abs(input.openingBalance) > MAX_AMOUNT) {
    throw new ValidationError('Số dư ban đầu không hợp lệ.');
  }
  const valid: SourceInput = { name, kind: input.kind, openingBalance: input.openingBalance };
  // Only store the flag when it differs from the kind's default, so changing kind stays natural.
  if (input.spendable !== undefined && input.spendable !== defaultSpendable(input.kind)) {
    valid.spendable = input.spendable;
  }
  if (isCredit(input.kind)) {
    if (input.creditLimit) {
      if (!Number.isInteger(input.creditLimit) || input.creditLimit < 0 || input.creditLimit > MAX_AMOUNT) {
        throw new ValidationError('Hạn mức không hợp lệ.');
      }
      valid.creditLimit = input.creditLimit;
    }
    if (input.paymentSourceId) {
      const payer = data.sources.find((s) => s.id === input.paymentSourceId);
      if (!payer || payer.archived || isCredit(payer.kind) || payer.id === ignoreId) {
        throw new ValidationError('Tài khoản trả thẻ không hợp lệ.');
      }
      valid.paymentSourceId = payer.id;
      valid.cardPayMode = input.cardPayMode === 'auto' ? 'auto' : 'reserve';
    }
    const day = (value: number | undefined, label: string) => {
      if (value === undefined || value === 0) return undefined;
      if (!Number.isInteger(value) || value < 1 || value > 31) throw new ValidationError(`${label} không hợp lệ.`);
      return value;
    };
    const statementDay = day(input.statementDay, 'Ngày chốt sao kê');
    const dueDay = day(input.dueDay, 'Ngày đến hạn');
    if (statementDay) valid.statementDay = statementDay;
    if (statementDay && dueDay) valid.dueDay = dueDay;
    if (input.periodFee) {
      if (!Number.isInteger(input.periodFee) || input.periodFee < 0 || input.periodFee > MAX_AMOUNT) {
        throw new ValidationError('Phí mỗi kỳ không hợp lệ.');
      }
      valid.periodFee = input.periodFee;
    }
  }
  if (input.kind === 'savings' && input.term) {
    const { start, months, rate } = input.term;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new ValidationError('Ngày gửi không hợp lệ.');
    if (!Number.isInteger(months) || months < 1 || months > 60) throw new ValidationError('Kỳ hạn không hợp lệ.');
    if (!Number.isFinite(rate) || rate < 0 || rate > 30) throw new ValidationError('Lãi suất không hợp lệ.');
    valid.term = { start, months, rate };
  }
  if (input.kind === 'investment' && input.gold) {
    const { chi } = input.gold;
    if (!Number.isFinite(chi) || chi <= 0 || chi > 100_000) throw new ValidationError('Số chỉ vàng không hợp lệ.');
    valid.gold = { chi: Math.round(chi * 100) / 100 };
  }
  return valid;
}

export function addSource(data: AppData, input: SourceInput, id: string = newId()): AppData {
  const valid = validate(data, input);
  return { ...data, sources: [...data.sources, { id, ...valid }] };
}

export function updateSource(data: AppData, id: string, input: SourceInput): AppData {
  const valid = validate(data, input, id);
  return {
    ...data,
    sources: data.sources.map((s) => {
      if (s.id !== id) return s;
      // Optional fields are replaced as a whole, so clearing one in the form clears it here.
      const {
        spendable: _spendable,
        creditLimit: _limit,
        paymentSourceId: _payer,
        cardPayMode: _mode,
        statementDay: _statement,
        dueDay: _due,
        periodFee: _fee,
        term: _term,
        gold: previousGold,
        ...rest
      } = s;
      // The last price entered stays with a changed quantity.
      const gold = valid.gold && { ...previousGold, ...valid.gold };
      return { ...rest, ...valid, ...(gold ? { gold } : {}) };
    }),
    // Holding instead of transferring: drop this card's automatic payments not made yet.
    ...(valid.cardPayMode === 'reserve'
      ? {
          transactions: data.transactions.filter(
            (t) => !(t.pending && t.linkedExpenseId && t.toSourceId === id),
          ),
        }
      : {}),
  };
}

export type RemoveOutcome = 'deleted' | 'archived';

/**
 * Deletes a source, or archives it when transactions still reference it so
 * their history stays intact. The last active source cannot be removed.
 */
export function removeSource(data: AppData, id: string): { data: AppData; outcome: RemoveOutcome } {
  const target = data.sources.find((s) => s.id === id);
  if (!target) return { data, outcome: 'deleted' };
  if (!target.archived && activeSources(data).length <= 1) {
    throw new ValidationError('Cần giữ lại ít nhất một tài khoản.');
  }
  const inUse = data.transactions.some((t) => t.sourceId === id || t.toSourceId === id);
  if (inUse) {
    return {
      data: {
        ...data,
        sources: data.sources.map((s) => (s.id === id ? { ...s, archived: true } : s)),
      },
      outcome: 'archived',
    };
  }
  return { data: { ...data, sources: data.sources.filter((s) => s.id !== id) }, outcome: 'deleted' };
}

export function restoreSource(data: AppData, id: string): AppData {
  const target = data.sources.find((s) => s.id === id);
  if (!target) return data;
  validate(data, target, id);
  return {
    ...data,
    sources: data.sources.map((s) => (s.id === id ? { ...s, archived: false } : s)),
  };
}
