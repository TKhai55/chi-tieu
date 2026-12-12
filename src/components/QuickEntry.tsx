import { PencilLine, Send } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { categoryLabel } from '../categories';
import { formatDayHeading, todayISO } from '../dates';
import { debtMoveLabel } from '../debts';
import { formatVND } from '../format';
import { addDays } from '../periods';
import { NEW_PERSON_ID } from '../debts';
import { openNewPerson, parseQuickText, type QuickInput } from '../quickText';
import type { AppData } from '../types';
import InfoTip from './InfoTip';

interface Props {
  data: AppData;
  onRecord: (input: QuickInput) => void;
  /** Open the full form with what was understood. */
  onEdit: (input: QuickInput) => void;
}

function dayLabel(date: string, today: string): string {
  if (date === today) return 'hôm nay';
  if (date === addDays(today, -1)) return 'hôm qua';
  // "thứ 6, 04/12": the weekday shows which day "thứ 6 tuần trước" was read as.
  const heading = formatDayHeading(date).toLowerCase();
  return date.slice(0, 4) === today.slice(0, 4) ? heading.slice(0, -5) : heading;
}

/** One line ("cà phê 45k momo") or a pasted bank message → a transaction, shown before saving. */
export default function QuickEntry({ data, onRecord, onEdit }: Props) {
  const [text, setText] = useState('');
  const today = todayISO();
  const parsed = useMemo(() => parseQuickText(data, text, today), [data, text, today]);
  // Someone new is shown as if their debt book were already open.
  const view = useMemo(() => {
    if (!parsed) return null;
    try {
      return openNewPerson(data, parsed, NEW_PERSON_ID);
    } catch {
      return { data, input: parsed };
    }
  }, [data, parsed]);
  const source = view && view.data.sources.find((s) => s.id === view.input.sourceId);
  const debtLabel = view && debtMoveLabel(view.data, view.input);
  const own =
    view &&
    view.data.sources.find((s) => s.id === (debtLabel && source?.kind === 'person' ? view.input.toSourceId : view.input.sourceId));
  const fresh = parsed?.newPerson ? ' · sổ nợ mới' : '';

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!parsed) return;
    onRecord(parsed);
    setText('');
  }

  return (
    <form className="quick-entry" onSubmit={submit}>
      <div className="quick-entry-row">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Gõ nhanh: cà phê 45k momo"
          aria-label="Gõ nhanh một giao dịch"
          enterKeyHint="send"
          autoComplete="off"
        />
        <button type="submit" className="primary icon-button" disabled={!parsed} aria-label="Ghi">
          <Send size={18} aria-hidden="true" />
        </button>
      </div>
      {text.trim() !== '' && (
        <p className="quick-entry-preview muted">
          {parsed ? (
            <>
              {debtLabel ? (
                <span>
                  <strong>
                    {debtLabel} {formatVND(parsed.amount)}
                  </strong>
                  {fresh} · {source?.kind === 'person' ? 'vào' : 'từ'} {own?.name} · {dayLabel(parsed.date, today)}
                </span>
              ) : (
                <span>
                  <strong className={parsed.type === 'income' ? 'text-good' : ''}>
                    {parsed.type === 'income' ? 'Thu' : 'Chi'} {formatVND(parsed.amount)}
                  </strong>{' '}
                  · {categoryLabel(data, parsed.categoryId)} ·{' '}
                  {source?.kind === 'person' ? `${source.name} trả hộ${fresh}` : source?.name} · {dayLabel(parsed.date, today)}
                </span>
              )}
              <button type="button" className="link-button" onClick={() => onEdit(parsed)}>
                <PencilLine size={14} aria-hidden="true" /> Sửa
              </button>
            </>
          ) : (
            <span>
              Thêm số tiền, ví dụ 45k, 1tr2, 2 triệu.
              <InfoTip>
                Gõ tên khoản, số tiền, tài khoản (momo, vcb, tiền mặt…), thêm ngày nếu không phải hôm nay ("hôm qua", "thứ
                2 tuần trước", "ngày 5", "3 ngày trước", 05/12), dấu + cho khoản thu. Cũng dán được tin nhắn biến động số dư của ngân hàng. App nhớ cách bạn ghi các
                khoản trước để đoán danh mục. Vay mượn: "trả hộ Nam 50k", "cho Nam vay 2tr", "Nam trả hộ cơm 50k", "mượn
                Nam 2tr"; người chưa có sổ nợ thì app mở sổ mới.
              </InfoTip>
            </span>
          )}
        </p>
      )}
    </form>
  );
}
