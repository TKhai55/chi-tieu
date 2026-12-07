import { ArrowDown, ArrowUp, ChevronLeft, FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { netSaved } from '../balances';
import { categoryLabel, findCategory, parentCategoryId } from '../categories';
import { todayISO } from '../dates';
import { filterTransactions, sumByType } from '../filters';
import { formatVND } from '../format';
import { categoryIcon, IconBadge, subcategoryIcon } from '../icons';
import {
  previousLabel,
  previousRange,
  rangeHistory,
  rangeLabels,
  readRangeKind,
  resolveRange,
  saveRangeKind,
  type RangeState,
} from '../ranges';
import { csvFileName, topExpenses, transactionsCsv } from '../report';
import { shareOrDownload } from '../share';
import { breakdownByChild, breakdownByParent, forecastPeriod, relativeChange } from '../stats';
import type { AppData, Transaction } from '../types';
import { useDialogs } from './Dialogs';
import EventsSection from './EventsSection';
import HistoryChart from './HistoryChart';
import RangeBar from './RangeBar';
import { YearReviewCard } from './YearReview';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
  /** Open on this range rather than the one last chosen here. */
  initialRange?: RangeState | null;
}

/** Last chosen range kind on this device. */
const RANGE_KEY = 'expense-app:stats-range';
const TOP_COUNT = 5;

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** "↑12%" against the previous period; red when spending grows (green for income). */
function ChangeTag({ current, previous, good }: { current: number; previous: number; good: boolean }) {
  const change = relativeChange(current, previous);
  if (change === null) return <span className="change-tag muted">mới</span>;
  if (Math.abs(change) < 0.01) return <span className="change-tag muted">=</span>;
  const up = change > 0;
  return (
    <span className={`change-tag ${up === good ? 'text-good' : 'text-danger'}`} title="So với khoảng trước">
      {up ? '↑' : '↓'}
      {percent(Math.abs(change))}
    </span>
  );
}

export default function StatsPage({ data, onChange, initialRange }: Props) {
  const { toast } = useDialogs();
  const today = todayISO();
  const [rangeState, setRangeState] = useState<RangeState>(() => initialRange ?? readRangeKind(RANGE_KEY));
  const chooseRange = (next: RangeState) => {
    setRangeState(next);
    saveRangeKind(RANGE_KEY, next);
    setDrillId(null);
  };
  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [drillId, setDrillId] = useState<string | null>(null);

  const range = resolveRange(data.settings, rangeState);
  const previous = previousRange(data.settings, rangeState);
  const { label: rangeLabel } = rangeLabels(data.settings, rangeState, today);
  const inPeriod = filterTransactions(data, { range: range ?? undefined });
  const inPrevious = previous ? filterTransactions(data, { range: previous }) : [];
  const compareLabel = previousLabel(rangeState.kind);
  const totals = sumByType(inPeriod);
  const previousTotals = sumByType(inPrevious);
  const expenseChange = relativeChange(totals.expense, previousTotals.expense);
  // Projecting makes sense for a pay period or a month in progress.
  const forecast =
    range && (rangeState.kind === 'period' || rangeState.kind === 'month') ? forecastPeriod(data, range, today) : null;
  const history = rangeHistory(data, rangeState);
  // Transfers into savings/reserve minus transfers back out, over this period.
  const saved = netSaved(data, inPeriod);

  const slices = drillId
    ? breakdownByChild(data, inPeriod, drillId)
    : breakdownByParent(data, inPeriod, type);
  const maxSlice = slices[0]?.amount ?? 0;
  const previousSlices = drillId ? [] : breakdownByParent(data, inPrevious, type);
  const previousAmount = (id: string) => previousSlices.find((s) => s.id === id)?.amount ?? 0;
  const top = topExpenses(inPeriod, TOP_COUNT);

  async function exportCsv(transactions: Transaction[], label: string) {
    const blob = new Blob([transactionsCsv(data, transactions)], { type: 'text/csv' });
    try {
      if (await shareOrDownload(blob, csvFileName(label), 'Chi tiêu')) toast(`Đã xuất ${transactions.length} giao dịch`);
    } catch {
      toast('Không xuất được file');
    }
  }

  const hasChildren = (parentId: string) =>
    breakdownByChild(data, inPeriod, parentId).some((s) => s.id !== parentId);

  return (
    <section>
      <RangeBar
        settings={data.settings}
        state={rangeState}
        onChange={chooseRange}
        quickKinds={['period', 'month', 'year', 'custom']}
        onSettingsChange={(settings) => onChange({ ...data, settings })}
      />

      <div className="hero stats-hero">
        <div className="hero-label">Đã chi · {rangeLabel}</div>
        <div className="hero-value">{formatVND(totals.expense)}</div>
        <div className="hero-sub stats-hero-sub">
          {expenseChange !== null && (
            <span className="delta">
              {expenseChange >= 0 ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
              {percent(Math.abs(expenseChange))} so với {compareLabel}
            </span>
          )}
          <span>
            Thu <strong>{formatVND(totals.income)}</strong>
          </span>
          <span>
            Chênh lệch <strong>{formatVND(totals.income - totals.expense)}</strong>
          </span>
          {saved !== 0 && (
            <span>
              {saved > 0 ? 'Để dành ròng' : 'Rút ra ròng'} <strong>{formatVND(Math.abs(saved))}</strong>
            </span>
          )}
        </div>
      </div>

      {rangeState.kind === 'year' && <YearReviewCard data={data} year={rangeState.anchor.slice(0, 4)} today={today} />}

      {forecast && (
        <div className="card forecast">
          <div className="muted">Dự kiến chi cả {rangeState.kind === 'month' ? 'tháng' : 'kỳ'} nếu giữ nhịp hiện tại</div>
          <div className="forecast-value">≈ {formatVND(forecast.projected)}</div>
          <div className="muted">
            Chi linh hoạt trung bình {formatVND(Math.round(forecast.dailyPace))}/ngày · còn{' '}
            {forecast.daysLeft} ngày. Tiền nhà, hoá đơn và du lịch chỉ tính một lần, không nhân lên.
          </div>
        </div>
      )}

      <div className="card breakdown">
        {drillId ? (
          <button type="button" className="back-link" onClick={() => setDrillId(null)}>
            <ChevronLeft size={18} aria-hidden="true" /> {findCategory(drillId)?.label}
          </button>
        ) : (
          <div className="segmented" role="group" aria-label="Loại">
            <button
              type="button"
              className={type === 'expense' ? 'active' : ''}
              onClick={() => setType('expense')}
            >
              Chi theo danh mục
            </button>
            <button
              type="button"
              className={type === 'income' ? 'active' : ''}
              onClick={() => setType('income')}
            >
              Thu theo danh mục
            </button>
          </div>
        )}

        {slices.length === 0 ? (
          <p className="muted empty">Chưa có dữ liệu trong khoảng này.</p>
        ) : (
          <ul className="breakdown-list">
            {slices.map((slice) => {
              const parentId = drillId ?? slice.id;
              const canDrill = !drillId && hasChildren(slice.id);
              const label =
                drillId && slice.id === drillId ? 'Chung' : categoryLabel(data, slice.id);
              const icon = drillId ? subcategoryIcon(slice.id, parentId) : categoryIcon(slice.id);
              const content = (
                <>
                  <IconBadge style={icon} size={34} />
                  <div className="breakdown-main">
                    <div className="breakdown-top">
                      <span className="breakdown-label">{label}</span>
                      <span className="breakdown-amount">{formatVND(slice.amount)}</span>
                    </div>
                    <div className="breakdown-bottom">
                      <span className="meter" aria-hidden="true">
                        <span style={{ width: `${(slice.amount / maxSlice) * 100}%` }} />
                      </span>
                      <span className="muted">{percent(slice.share)}</span>
                      {previousSlices.length > 0 && <ChangeTag current={slice.amount} previous={previousAmount(slice.id)} good={type === 'income'} />}
                    </div>
                  </div>
                </>
              );
              return (
                <li key={slice.id}>
                  {canDrill ? (
                    <button type="button" className="breakdown-row" onClick={() => setDrillId(slice.id)}>
                      {content}
                    </button>
                  ) : (
                    <div className="breakdown-row">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {top.length > 0 && (
        <div className="card">
          <h3 className="card-title">Khoản chi lớn nhất</h3>
          <ul className="top-list">
            {top.map((t) => (
              <li key={t.id}>
                <IconBadge style={subcategoryIcon(t.categoryId, parentCategoryId(data, t.categoryId))} size={30} />
                <div className="row-main">
                  <div className="breakdown-label">{t.note || categoryLabel(data, t.categoryId)}</div>
                  <div className="muted">
                    {t.date.slice(8)}/{t.date.slice(5, 7)}
                    {t.note ? ` · ${categoryLabel(data, t.categoryId)}` : ''}
                  </div>
                </div>
                <strong className="amount">{formatVND(t.amount)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      {history.length > 0 && (
        <HistoryChart
          history={history}
          selectedKey={range?.key ?? ''}
          unit={rangeState.kind === 'week' ? 'tuần' : rangeState.kind === 'period' ? 'kỳ' : 'tháng'}
          title={rangeState.kind === 'year' ? `Thu chi từng tháng năm ${rangeState.anchor.slice(0, 4)}` : undefined}
          onSelect={(column) =>
            // A month of the year view opens that month; otherwise jump to that column.
            chooseRange({ kind: rangeState.kind === 'year' ? 'month' : rangeState.kind, anchor: column.start })
          }
        />
      )}
      <EventsSection data={data} onChange={onChange} />

      <h2>Xuất Excel (CSV)</h2>
      <div className="card form">
        <p className="muted export-note">
          Mở được bằng Excel, Numbers, Google Sheets. Trên iPhone chọn "Lưu vào Tệp". Đang xem: {rangeLabel}.
        </p>
        <div className="two-cols">
          <button type="button" onClick={() => exportCsv(inPeriod, range?.key ?? 'tat-ca')}>
            <FileSpreadsheet size={16} aria-hidden="true" /> Đang xem
          </button>
          <button type="button" onClick={() => exportCsv(data.transactions, 'tat-ca')}>
            <FileSpreadsheet size={16} aria-hidden="true" /> Toàn bộ
          </button>
        </div>
      </div>
    </section>
  );
}
