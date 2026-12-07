import { Bell, BellOff, Send } from 'lucide-react';
import { useState } from 'react';
import { todayISO } from '../dates';
import {
  disablePush,
  enablePush,
  PUSH_HOURS,
  pushHour,
  pushState,
  setPushHour,
  syncPush,
  testPush,
  type PushState,
} from '../push';
import { scheduledReminders } from '../reminders';
import type { AppData } from '../types';
import type { Cloud } from '../useCloud';
import { useDialogs } from './Dialogs';

export function pushLabel(state: PushState): string {
  switch (state) {
    case 'on':
      return `Đang bật · ${pushHour()}h những ngày có việc`;
    case 'denied':
      return 'Đã bị chặn trong cài đặt máy';
    case 'needs-install':
      return 'Mở app từ màn hình chính để bật';
    case 'needs-login':
      return 'Đăng nhập để bật';
    case 'unsupported':
      return 'Trình duyệt này không hỗ trợ';
    default:
      return 'Đang tắt';
  }
}

function ddmm(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}`;
}

/** Turn reminder notifications on or off on this device, and see what is scheduled. */
export default function NotificationSettings({ data, cloud }: { data: AppData; cloud: Cloud }) {
  const { toast } = useDialogs();
  const signedIn = !!cloud.user?.verified;
  const token = async () => (signedIn ? (await cloud.engine()).idToken() : null);
  const [state, setState] = useState(() => pushState(signedIn));
  const [busy, setBusy] = useState(false);
  const [hour, setHour] = useState(pushHour);
  const upcoming = scheduledReminders(data, todayISO()).slice(0, 5);

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    try {
      await action();
      toast(done);
    } catch (e) {
      toast(
        e instanceof Error && e.message === 'permission'
          ? 'Chưa được cho phép. Vào Cài đặt iPhone → Thông báo → Chi tiêu để bật.'
          : 'Không bật được thông báo, thử lại sau.',
      );
    } finally {
      setState(pushState(signedIn));
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card form">
        <p className="muted">
          Nhắc trả thẻ, nạp tiền trả thẻ, khoản định kỳ, ngày lương, hẹn trả nợ, sổ tiết kiệm đáo hạn, số tiền tiêu
          được mỗi tuần mới và khi sắp vượt budget hiện thành thông báo vào giờ bạn chọn, kể cả khi không mở app.
          Bật riêng trên từng máy.
        </p>
        {state === 'needs-install' && (
          <p className="muted">
            Trên iPhone, thông báo chỉ dùng được khi mở app từ màn hình chính: Safari → Chia sẻ → Thêm vào
            MH chính, rồi mở app từ biểu tượng đó (cần iOS 16.4 trở lên).
          </p>
        )}
        {state === 'needs-login' && (
          <p className="muted">
            Đăng nhập ở Cài đặt → Tài khoản &amp; đồng bộ để bật thông báo (máy chủ gửi thông báo chỉ nhận người đã
            đăng nhập).
          </p>
        )}
        {state === 'denied' && (
          <p className="muted">Thông báo đang bị chặn. Vào Cài đặt của máy → Thông báo → Chi tiêu để cho phép.</p>
        )}
        {state === 'off' && (
          <button type="button" className="primary" disabled={busy} onClick={() => run(() => enablePush(data, token), 'Đã bật thông báo')}>
            <Bell size={16} aria-hidden="true" /> Bật thông báo
          </button>
        )}
        {state === 'on' && (
          <label>
            Giờ nhận thông báo
            <select
              value={hour}
              disabled={busy}
              onChange={(e) => {
                const next = Number(e.target.value);
                setHour(next);
                setPushHour(next);
                void run(() => syncPush(data, token, true), `Sẽ nhắc lúc ${next}h`);
              }}
            >
              {PUSH_HOURS.map((h) => (
                <option key={h} value={h}>
                  {h}h{h < 12 ? ' sáng' : h < 18 ? ' chiều' : ' tối'}
                </option>
              ))}
            </select>
          </label>
        )}
        {state === 'on' && (
          <div className="row-actions wrap-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (!(await testPush(token))) throw new Error('test');
                }, 'Đã gửi thông báo thử')
              }
            >
              <Send size={16} aria-hidden="true" /> Gửi thử
            </button>
            <button type="button" className="danger" disabled={busy} onClick={() => run(() => disablePush(token), 'Đã tắt thông báo')}>
              <BellOff size={16} aria-hidden="true" /> Tắt
            </button>
          </div>
        )}
      </div>

      {state === 'on' && (
        <div className="card">
          <h3 className="card-title">Sắp tới</h3>
          {upcoming.length === 0 ? (
            <p className="muted">Chưa có nhắc nào trong 35 ngày tới.</p>
          ) : (
            <ul className="week-list">
              {upcoming.map((r) => (
                <li key={`${r.date}:${r.tag}`}>
                  <span>{r.title}</span>
                  <span className="muted">{ddmm(r.date)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="muted form-note">
            Nội dung nhắc được mã hoá ngay trên máy này trước khi gửi lên máy chủ gửi thông báo; máy chủ (và
            người vận hành) chỉ thấy ngày nhắc. Tắt thông báo là xoá.
          </p>
        </div>
      )}
    </>
  );
}
