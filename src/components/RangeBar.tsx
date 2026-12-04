import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { todayISO } from '../dates';
import { formatTileVND } from '../format';
import { periodOf } from '../periods';
import {
  canShift,
  lastMonthsRange,
  RANGE_KINDS,
  rangeLabels,
  resolveRange,
  shiftRange,
  yearToDateRange,
  type RangeKind,
  type RangeState,
} from '../ranges';
import type { Settings } from '../types';
import { PeriodStartEdit } from './PeriodBar';

interface Props {
  settings: Settings;
  state: RangeState;
  onChange: (state: RangeState) => void;
  /** Thu / Chi / Chênh lệch under the bar (the transaction list); left out on the stats page. */
  totals?: { income: number; expense: number };
  /** Kinds shown as always-visible chips above the bar (the stats page); the rest stay in ▾. */
  quickKinds?: RangeKind[];
  onSettingsChange: (settings: Settings) => void;
}

const SHIFT_LABELS: Partial<Record<RangeKind, [string, string]>> = {
  period: ['Kỳ trước', 'Kỳ sau'],
  week: ['Tuần trước', 'Tuần sau'],
  month: ['Tháng trước', 'Tháng sau'],
  year: ['Năm trước', 'Năm sau'],
};

/**
 * The time range being shown (pay period, week, month, year, custom dates or everything),
 * with ‹ › to move. The choice of kind sits behind the label.
 */
export default function RangeBar({ settings, state, onChange, totals, quickKinds, onSettingsChange }: Props) {
  const [menu, setMenu] = useState<'closed' | 'open' | 'start'>('closed');
  const today = todayISO();
  const { caption, label } = rangeLabels(settings, state, today);
  const range = resolveRange(settings, state);
  const shift = canShift(state);
  const [back, forward] = SHIFT_LABELS[state.kind] ?? ['', ''];

  function choose(kind: RangeKind) {
    if (kind === 'custom') {
      // Start from what is on screen, so the dates only need a small change.
      const current = range ?? { start: `${today.slice(0, 7)}-01`, end: today };
      onChange({ kind, anchor: today, start: current.start, end: current.end });
      return;
    }
    // Keep looking at roughly the same time when switching kind.
    onChange({ kind, anchor: range && range.start <= today && today <= range.end ? today : (range?.start ?? today) });
    setMenu('closed');
  }

  const customEditor = state.kind === 'custom' && range && (
    <>
      <div className="two-cols">
        <label>
          Từ ngày
          <input
            type="date"
            value={range.start}
            max={range.end}
            onChange={(e) => e.target.value && onChange({ ...state, start: e.target.value })}
          />
        </label>
        <label>
          Đến ngày
          <input
            type="date"
            value={range.end}
            min={range.start}
            onChange={(e) => e.target.value && onChange({ ...state, end: e.target.value })}
          />
        </label>
      </div>
      <div className="range-quick">
        <button type="button" className="link-button" onClick={() => onChange(lastMonthsRange(today, 3))}>
          3 tháng gần nhất
        </button>
        <button type="button" className="link-button" onClick={() => onChange(lastMonthsRange(today, 6))}>
          6 tháng gần nhất
        </button>
        <button type="button" className="link-button" onClick={() => onChange(yearToDateRange(today))}>
          Từ đầu năm
        </button>
      </div>
    </>
  );

  return (
    <div className="period-bar range-bar">
      {quickKinds && (
        <div className="choice-chips range-quick-kinds" role="group" aria-label="Xem theo">
          {quickKinds.map((id) => (
            <button key={id} type="button" className={state.kind === id ? 'active' : ''} onClick={() => choose(id)}>
              {RANGE_KINDS.find((k) => k.id === id)!.label}
            </button>
          ))}
        </div>
      )}
      {quickKinds && customEditor && <div className="range-menu">{customEditor}</div>}
      {/* With chips on top, custom dates need no label row underneath. */}
      {!(quickKinds && customEditor) && (
        <div className="period-nav">
          {shift ? (
            <button type="button" className="icon-button" aria-label={back} onClick={() => onChange(shiftRange(settings, state, -1))}>
              <ChevronLeft size={20} />
            </button>
          ) : (
            <span className="nav-spacer" />
          )}
          <button
            type="button"
            className="period-label"
            aria-expanded={menu !== 'closed'}
            onClick={() => setMenu(menu === 'closed' ? 'open' : 'closed')}
          >
            <span className="period-caption">
              {caption} <ChevronDown size={12} aria-hidden="true" />
            </span>
            <span className="period-range">{label}</span>
          </button>
          {shift ? (
            <button type="button" className="icon-button" aria-label={forward} onClick={() => onChange(shiftRange(settings, state, 1))}>
              <ChevronRight size={20} />
            </button>
          ) : (
            <span className="nav-spacer" />
          )}
        </div>
      )}

      {menu === 'open' && (
        <div className="range-menu">
          <div className="choice-chips range-kinds" role="group" aria-label="Xem theo">
            {RANGE_KINDS.map((k) => (
              <button key={k.id} type="button" className={state.kind === k.id ? 'active' : ''} onClick={() => choose(k.id)}>
                {k.label}
              </button>
            ))}
          </div>
          {!quickKinds && customEditor}
          {state.kind === 'period' && (
            <button type="button" className="link-button" onClick={() => setMenu('start')}>
              Đổi ngày bắt đầu kỳ này (lương về sớm/muộn)
            </button>
          )}
        </div>
      )}
      {menu === 'start' && state.kind === 'period' && (
        <PeriodStartEdit
          settings={settings}
          period={periodOf(settings, state.anchor)}
          onSettingsChange={onSettingsChange}
          onDone={() => setMenu('closed')}
        />
      )}

      {totals && (
        <div className="range-totals">
          <div>
            <span className="muted">Thu</span>
            <span className="amount income">
              {totals.income > 0 ? '+' : ''}
              {formatTileVND(totals.income)}
            </span>
          </div>
          <div>
            <span className="muted">Chi</span>
            <span className="amount">
              {totals.expense > 0 ? '−' : ''}
              {formatTileVND(totals.expense)}
            </span>
          </div>
          <div>
            <span className="muted">Chênh lệch</span>
            <span className={`amount ${totals.income < totals.expense ? 'negative' : 'income'}`}>
              {formatTileVND(totals.income - totals.expense)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
