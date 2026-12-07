import { ArrowLeft, ArrowRight, CloudDownload, LogIn, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useRef, useState, type TouchEvent } from 'react';
import { amountFromExpression } from '../amount';
import { todayISO } from '../dates';
import { inIOSBrowser } from '../device';
import { cloudEnabled } from '../firebaseConfig';
import { applyOnboarding, skipOnboarding, START_KINDS, type StartAccount } from '../onboarding';
import { SOURCE_KIND_LABELS } from '../sources';
import type { AppData, SourceKind } from '../types';
import AmountInput from './AmountInput';
import InstallPicture from './InstallPicture';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
  /** Leave the first-run screen for sign-in or restoring a backup (shown again if still empty). */
  onSignIn: () => void;
  onRestore: () => void;
  onGuide: () => void;
}

type Row = { key: number; name: string; kind: SourceKind; text: string };

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const LAST_STEP = 3;
/** A sideways swipe at least this long (px), and mostly sideways, changes the step. */
const SWIPE_MIN = 60;

/** First open: payday, the accounts you have today and their balances, then a few tips. */
export default function Onboarding({ data, onChange, onSignIn, onRestore, onGuide }: Props) {
  const [step, setStep] = useState(0);
  // iPhone Safari: install first, or what is entered here stays behind in the browser.
  const [installFirst, setInstallFirst] = useState(inIOSBrowser);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => {
    // Typing an amount or picking from a list is not a swipe.
    const target = e.target as HTMLElement;
    touch.current = target.closest('input, select, .keypad')
      ? null
      : { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start || installFirst) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dy) > Math.abs(dx) / 2) return;
    setStep((s) => Math.min(Math.max(s + (dx < 0 ? 1 : -1), 0), LAST_STEP));
  };
  const [payday, setPayday] = useState(data.settings.periodStartDay);
  const [rows, setRows] = useState<Row[]>([
    { key: 1, name: 'Tiền mặt', kind: 'cash', text: '' },
    { key: 2, name: 'Ngân hàng', kind: 'bank', text: '' },
  ]);
  const update = (key: number, change: Partial<Row>) =>
    setRows(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const accounts: StartAccount[] = rows.map((r) => ({
    name: r.name,
    kind: r.kind,
    amount: amountFromExpression(r.text) ?? 0,
  }));

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-label="Bắt đầu dùng Chi tiêu">
      {installFirst ? (
        <div className="onboarding-body">
          <h1>Cài app trước đã</h1>
          <p>
            Bạn đang mở bằng <strong>Safari</strong>. Hãy thêm app vào màn hình chính rồi mở từ biểu tượng đó:{' '}
            <strong>dữ liệu nhập ở Safari không chuyển sang app</strong> trên màn hình chính.
          </p>
          <InstallPicture />
          <ol className="onboarding-tips">
            <li>
              Bấm nút <strong>Chia sẻ</strong> (ô vuông có mũi tên lên) ở thanh dưới của Safari.
            </li>
            <li>
              Kéo xuống, chọn <strong>Thêm vào MH chính</strong>, rồi bấm <strong>Thêm</strong>.
            </li>
            <li>
              Ra màn hình chính, mở biểu tượng <strong>Chi tiêu</strong> và bắt đầu từ đó.
            </li>
          </ol>
          <button type="button" className="link-button" onClick={() => setInstallFirst(false)}>
            Chỉ xem thử trong Safari
          </button>
        </div>
      ) : (
        <div className="onboarding-body" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          <div className="onboarding-dots" aria-hidden="true">
            {Array.from({ length: LAST_STEP + 1 }, (_, i) => (
              <span key={i} className={i === step ? 'on' : ''} />
            ))}
          </div>

          {step === 0 && (
            <>
              <h1>Chào bạn 👋</h1>
              <p>
                <strong>Chi tiêu</strong> giúp ghi lại tiền ra vào và cho biết{' '}
                <strong>tuần này còn tiêu được bao nhiêu</strong> tới kỳ lương sau. Mất khoảng 1 phút để bắt đầu.
              </p>
              <button type="button" className="primary block" onClick={() => setStep(1)}>
                Bắt đầu <ArrowRight size={18} aria-hidden="true" />
              </button>
              {cloudEnabled && (
                <button type="button" className="block" onClick={onSignIn}>
                  <LogIn size={18} aria-hidden="true" /> Đã dùng trên máy khác? Đăng nhập
                </button>
              )}
              <button type="button" className="block" onClick={onRestore}>
                <CloudDownload size={18} aria-hidden="true" /> Khôi phục từ file sao lưu
              </button>
            </>
          )}

          {step === 1 && (
            <>
              <h2>Bạn nhận lương ngày nào?</h2>
              <p className="muted">
                Mỗi kỳ chi tiêu tính từ ngày lương tới hôm trước kỳ lương sau. Không có lương cố định thì chọn ngày 1
                (tính theo tháng). Đổi được trong Cài đặt.
              </p>
              <label>
                Ngày nhận lương
                <select value={payday} onChange={(e) => setPayday(Number(e.target.value))}>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      Ngày {d}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <h2>Bạn đang có những tài khoản nào?</h2>
              <p className="muted">
                Nhập số tiền <strong>hiện có hôm nay</strong> (xem app ngân hàng, ví). Thẻ tín dụng: nhập số đang nợ.
                Không cần chính xác tuyệt đối, sửa được sau ở tab Tài khoản.
              </p>
              <ul className="onboarding-accounts">
                {rows.map((r) => (
                  <li key={r.key} className="card form">
                    <div className="onboarding-account-head">
                      <select
                        aria-label="Loại"
                        value={r.kind}
                        onChange={(e) => update(r.key, { kind: e.target.value as SourceKind })}
                      >
                        {START_KINDS.map((k) => (
                          <option key={k} value={k}>
                            {SOURCE_KIND_LABELS[k]}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="icon-button danger"
                        aria-label={`Bỏ ${r.name || 'tài khoản'}`}
                        onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <input
                      aria-label="Tên tài khoản"
                      placeholder="Tên, ví dụ MoMo, Vietcombank"
                      value={r.name}
                      onChange={(e) => update(r.key, { name: e.target.value })}
                    />
                    <AmountInput
                      label={r.kind === 'credit_card' ? 'Đang nợ' : 'Số dư hiện tại'}
                      value={r.text}
                      onChange={(text) => update(r.key, { text })}
                      allowZero
                    />
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="block ghost"
                onClick={() => setRows([...rows, { key: Date.now(), name: '', kind: 'ewallet', text: '' }])}
              >
                <Plus size={18} aria-hidden="true" /> Thêm tài khoản (ví, tiết kiệm, thẻ…)
              </button>
            </>
          )}

          {step === 3 && (
            <>
              <h2>
                <Sparkles size={22} aria-hidden="true" /> Xong rồi!
              </h2>
              <ul className="onboarding-tips">
                <li>
                  Bấm nút <strong>+</strong> ở góc dưới để ghi khoản chi, thu, chuyển tiền hay vay nợ.
                </li>
                <li>
                  Thanh trên cùng cho biết <strong>tuần này còn tiêu được</strong> bao nhiêu; ngày tiêu quá mức hiện đỏ.
                </li>
                <li>Hằng ngày chỉ cần ghi chi tiêu. Khi nhận lương, app nhắc nhập lương.</li>
                {cloudEnabled && (
                  <li>
                    Muốn dùng nhiều máy và không mất dữ liệu: <strong>Cài đặt → Tài khoản &amp; đồng bộ</strong> (mã hoá
                    đầu-cuối).
                  </li>
                )}
              </ul>
              <button
                type="button"
                className="link-button"
                onClick={() => {
                  onChange(applyOnboarding(data, payday, accounts, todayISO()));
                  onGuide();
                }}
              >
                Xem hướng dẫn đầy đủ
              </button>
            </>
          )}
        </div>
      )}

      {!installFirst && (
        <div className="onboarding-actions">
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)}>
              <ArrowLeft size={18} aria-hidden="true" /> Quay lại
            </button>
          )}
          {step === 0 && (
            <button type="button" className="link-button" onClick={() => onChange(skipOnboarding(data, todayISO()))}>
              Bỏ qua, tự thiết lập sau
            </button>
          )}
          {(step === 1 || step === 2) && (
            <button type="button" className="primary" onClick={() => setStep(step + 1)}>
              Tiếp <ArrowRight size={18} aria-hidden="true" />
            </button>
          )}
          {step === 3 && (
            <button
              type="button"
              className="primary"
              onClick={() => onChange(applyOnboarding(data, payday, accounts, todayISO()))}
            >
              Vào app <ArrowRight size={18} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
