import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { amountFromExpression } from '../amount';
import { equalShares, people } from '../debts';
import { formatVND } from '../format';
import type { AppData } from '../types';
import AmountInput from './AmountInput';

export interface SplitRow {
  key: string;
  /** An existing person, or a new name to create. */
  personId?: string;
  newName?: string;
  /** Typed amount; empty = an equal share. */
  text: string;
}

export interface SplitState {
  rows: SplitRow[];
  includeMe: boolean;
}

export interface SplitResult {
  myShare: number;
  parts: { personId?: string; newName?: string; amount: number }[];
  /** Parts add up to the bill. */
  balanced: boolean;
}

/** Equal shares for rows without a typed amount (and for me, when I'm in). */
export function computeSplit(state: SplitState, total: number): SplitResult {
  const typed = state.rows.map((r) => (r.text ? (amountFromExpression(r.text) ?? 0) : null));
  const typedSum = typed.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const equalCount = state.rows.filter((r) => !r.text).length + (state.includeMe ? 1 : 0);
  const equal = equalCount > 0 ? equalShares(Math.max(total - typedSum, 0), equalCount) : [];
  // The rounding remainder lands on the first equal share: me when I'm in.
  let next = state.includeMe ? 1 : 0;
  const amounts = state.rows.map((_, i) => typed[i] ?? equal[next++] ?? 0);
  const othersSum = amounts.reduce((a, b) => a + b, 0);
  const myShare = state.includeMe ? (equal[0] ?? 0) : 0;
  return {
    myShare,
    parts: state.rows.map((r, i) => ({ personId: r.personId, newName: r.newName, amount: amounts[i] })),
    balanced: myShare + othersSum === total,
  };
}

let rowKey = 0;

interface Props {
  data: AppData;
  total: number;
  value: SplitState;
  onChange: (value: SplitState) => void;
}

/** Pick who shared the bill; equal shares by default, any share can be typed instead. */
export default function SplitBill({ data, total, value, onChange }: Props) {
  const [newName, setNewName] = useState('');
  const result = computeSplit(value, total);
  const available = people(data).filter((p) => !value.rows.some((r) => r.personId === p.id));
  const name = (r: SplitRow) => (r.personId ? people(data).find((p) => p.id === r.personId)?.name : r.newName) ?? '?';
  const add = (row: Omit<SplitRow, 'key' | 'text'>) =>
    onChange({ ...value, rows: [...value.rows, { ...row, key: String(++rowKey), text: '' }] });

  return (
    <div className="split-bill">
      {available.length > 0 && (
        <div className="quick-chips">
          {available.map((p) => (
            <button key={p.id} type="button" className="quick-chip suggestion" onClick={() => add({ personId: p.id })}>
              <Plus size={14} aria-hidden="true" /> {p.name}
            </button>
          ))}
        </div>
      )}
      <div className="inline-form">
        <input placeholder="Thêm người (tên)" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button
          type="button"
          disabled={!newName.trim()}
          onClick={() => {
            add({ newName: newName.trim() });
            setNewName('');
          }}
        >
          Thêm
        </button>
      </div>

      {value.rows.length > 0 && (
        <ul className="split-list">
          <li>
            <label className="checkbox small">
              <input
                type="checkbox"
                checked={value.includeMe}
                onChange={(e) => onChange({ ...value, includeMe: e.target.checked })}
              />
              Phần của bạn
            </label>
            <strong>{formatVND(result.myShare)}</strong>
          </li>
          {value.rows.map((r, i) => (
            <li key={r.key}>
              <span className="split-name">{name(r)}</span>
              <div className="split-amount">
                <AmountInput
                  label={`Phần của ${name(r)}`}
                  hideLabel
                  value={r.text || String(result.parts[i].amount)}
                  onChange={(text) =>
                    onChange({ ...value, rows: value.rows.map((x) => (x.key === r.key ? { ...x, text } : x)) })
                  }
                  allowZero
                />
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label={`Bỏ ${name(r)}`}
                onClick={() => onChange({ ...value, rows: value.rows.filter((x) => x.key !== r.key) })}
              >
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {value.rows.length > 0 && !result.balanced && (
        <p className="text-danger">Tổng các phần chưa bằng {formatVND(total)}.</p>
      )}
    </div>
  );
}
