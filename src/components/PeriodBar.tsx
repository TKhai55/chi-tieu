import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { todayISO } from '../dates';
import { ValidationError } from '../errors';
import { formatPeriod, nominalStart, periodOf, setPeriodStart, type Period } from '../periods';
import type { Settings } from '../types';

interface Props {
  settings: Settings;
  period: Period;
  onNavigate: (delta: number) => void;
  onSettingsChange: (settings: Settings) => void;
}

/** Move the start of one period (e.g. salary came early), or put it back to the usual day. */
export function PeriodStartEdit({
  settings,
  period,
  onSettingsChange,
  onDone,
}: {
  settings: Settings;
  period: Period;
  onSettingsChange: (settings: Settings) => void;
  onDone: () => void;
}) {
  const [date, setDate] = useState(period.start);
  const [error, setError] = useState<string | null>(null);
  const overridden = period.key in settings.periodStartOverrides;

  function save(next: string | null) {
    try {
      onSettingsChange(setPeriodStart(settings, period.key, next));
      setError(null);
      onDone();
    } catch (e) {
      if (e instanceof ValidationError) setError(e.message);
      else throw e;
    }
  }

  return (
    <div className="period-edit">
      <label>
        <span>
          <CalendarDays size={14} aria-hidden="true" /> Kỳ này bắt đầu ngày (ví dụ lương về sớm)
        </span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      {error && <p className="message error">{error}</p>}
      <div className="row-actions">
        <button type="button" className="primary" onClick={() => save(date)}>
          Lưu
        </button>
        {overridden && (
          <button type="button" onClick={() => save(null)}>
            Về ngày {nominalStart(period.key, settings.periodStartDay).slice(8)} như thường lệ
          </button>
        )}
        <button type="button" onClick={onDone}>
          Huỷ
        </button>
      </div>
    </div>
  );
}

export default function PeriodBar({ settings, period, onNavigate, onSettingsChange }: Props) {
  const [editing, setEditing] = useState(false);
  const isCurrent = periodOf(settings, todayISO()).key === period.key;
  const overridden = period.key in settings.periodStartOverrides;

  return (
    <div className="period-bar">
      <div className="period-nav">
        <button type="button" className="icon-button" aria-label="Kỳ trước" onClick={() => onNavigate(-1)}>
          <ChevronLeft size={20} />
        </button>
        <button type="button" className="period-label" aria-expanded={editing} onClick={() => setEditing(!editing)}>
          <span className="period-caption">
            {isCurrent ? 'Kỳ hiện tại' : 'Kỳ'}
            {overridden && ' · đã đổi ngày'}
          </span>
          <span className="period-range">{formatPeriod(period)}</span>
        </button>
        <button type="button" className="icon-button" aria-label="Kỳ sau" onClick={() => onNavigate(1)}>
          <ChevronRight size={20} />
        </button>
      </div>

      {editing && (
        <PeriodStartEdit
          key={period.key}
          settings={settings}
          period={period}
          onSettingsChange={onSettingsChange}
          onDone={() => setEditing(false)}
        />
      )}
    </div>
  );
}
