import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { categoryLabel } from '../categories';
import { formatVND } from '../format';
import { relativeChange } from '../stats';
import type { AppData } from '../types';
import { reviewYear, yearReview } from '../yearReview';

const percent = (share: number) => `${Math.round(share * 100)}%`;

function change(current: number, previous: number): string {
  const c = relativeChange(current, previous);
  if (c === null) return 'mới có';
  if (Math.abs(c) < 0.01) return 'như cũ';
  return `${c > 0 ? 'tăng' : 'giảm'} ${percent(Math.abs(c))}`;
}

/** Stats → Năm: the year's highlights in a few lines. */
export function YearReviewCard({ data, year, today }: { data: AppData; year: string; today: string }) {
  const r = yearReview(data, year, today);
  if (!r) return null;
  const difference = r.income - r.expense;
  return (
    <div className="card year-review">
      <h3 className="card-title">
        <Sparkles size={18} aria-hidden="true" /> Tổng kết năm {r.year}
        {r.partial ? ' (tới hôm nay)' : ''}
      </h3>
      <ul>
        {r.keptShare !== null && difference >= 0 ? (
          <li>
            Giữ lại <strong>{percent(r.keptShare)}</strong> thu nhập: {formatVND(difference)}.
          </li>
        ) : (
          <li>
            Chi nhiều hơn thu <strong className="text-danger">{formatVND(-difference)}</strong>.
          </li>
        )}
        {r.saved > 0 && <li>Chuyển vào tiết kiệm, dự phòng: {formatVND(r.saved)}.</li>}
        <li>
          Trung bình chi <strong>{formatVND(r.monthlyExpense)}</strong> một tháng ({r.months} tháng).
        </li>
        {r.topMonth && (
          <li>
            Chi nhiều nhất tháng {r.topMonth.month}: {formatVND(r.topMonth.expense)}
            {r.lowMonth && r.lowMonth.month !== r.topMonth.month
              ? `; ít nhất tháng ${r.lowMonth.month}: ${formatVND(r.lowMonth.expense)}`
              : ''}
            .
          </li>
        )}
        {r.topCategories.length > 0 && (
          <li>
            Tốn nhất:{' '}
            {r.topCategories.map((s) => `${categoryLabel(data, s.id)} ${percent(s.share)}`).join(', ')}.
          </li>
        )}
        {r.biggest && (
          <li>
            Khoản lớn nhất: {r.biggest.note || categoryLabel(data, r.biggest.categoryId)} {formatVND(r.biggest.amount)}{' '}
            ({r.biggest.date.slice(8)}/{r.biggest.date.slice(5, 7)}).
          </li>
        )}
        {r.previous && (
          <li>
            So với năm {Number(r.year) - 1}: chi {change(r.expense, r.previous.expense)}, thu{' '}
            {change(r.income, r.previous.income)}
            {r.partial ? ' (năm nay chưa hết)' : ''}.
          </li>
        )}
        <li className="muted">
          Đã ghi {r.count.toLocaleString('vi-VN')} khoản thu chi trong {r.daysRecorded} ngày.
        </li>
      </ul>
    </div>
  );
}

const HIDDEN_KEY = 'expense-app:year-review-hidden';

/** In December and January, a nudge on the main page to look back at the year. */
export function YearReviewBanner({ data, today, onOpen }: { data: AppData; today: string; onOpen: (year: string) => void }) {
  const year = reviewYear(today);
  const [hidden, setHidden] = useState(() => {
    try {
      return window.localStorage.getItem(HIDDEN_KEY) === year;
    } catch {
      return false;
    }
  });
  if (!year || hidden || !yearReview(data, year, today)) return null;
  const hide = () => {
    try {
      window.localStorage.setItem(HIDDEN_KEY, year);
    } catch {
      // Private mode: hidden until the app is reopened.
    }
    setHidden(true);
  };
  return (
    <div className="card year-banner">
      <Sparkles size={20} aria-hidden="true" />
      <button type="button" className="link-button" onClick={() => onOpen(year)}>
        Xem tổng kết năm {year}
      </button>
      <button type="button" className="link-button muted" onClick={hide}>
        Ẩn
      </button>
    </div>
  );
}
