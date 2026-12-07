import { CheckCircle2, ChevronRight, Circle, ListChecks } from 'lucide-react';
import { useEffect } from 'react';
import { CLOUD_AUTH_KEY, cloudEnabled, pushEnabled } from '../firebaseConfig';
import { pushState } from '../push';
import type { AppData } from '../types';
import type { Cloud } from '../useCloud';
import type { SettingsScreen } from './SettingsPage';

/** Signed in on this device before: the account is still loading, not missing. */
function wasSignedIn(): boolean {
  try {
    return window.localStorage.getItem(CLOUD_AUTH_KEY) === '1';
  } catch {
    return false;
  }
}

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
  cloud: Cloud;
  onOpenAccounts: () => void;
  onOpenSettings: (screen: SettingsScreen) => void;
}

/** The few things a new user should do, ticked off as they get done; hides when all are. */
export default function StarterChecklist({ data, onChange, cloud, onOpenAccounts, onOpenSettings }: Props) {
  const starter = data.settings.starter ?? {};
  const marked = new Set(starter.done ?? []);
  const signedIn = !!cloud.user?.verified;
  // Saved with the data (and synced), so the list stays as left on every device.
  const save = (next: NonNullable<typeof starter>) =>
    onChange({ ...data, settings: { ...data.settings, starter: next } });
  const checks = [
    {
      id: 'balances',
      label: 'Nhập số dư các tài khoản',
      done: data.sources.some((s) => s.openingBalance !== 0) || data.transactions.length > 0,
      open: onOpenAccounts,
    },
    {
      id: 'expense',
      label: 'Ghi khoản chi đầu tiên (nút + ở góc dưới)',
      done: data.transactions.some((t) => t.type === 'expense'),
    },
    ...(cloudEnabled
      ? [
          {
            id: 'signin',
            label: 'Đăng nhập để không mất dữ liệu',
            done: signedIn,
            open: () => onOpenSettings('cloud'),
          },
          {
            id: 'password',
            label: 'Tạo mật khẩu dữ liệu và lưu mã khôi phục',
            done: signedIn && cloud.status !== 'setup' && cloud.status !== 'locked' && cloud.hasRecovery,
            open: () => onOpenSettings('cloud'),
          },
        ]
      : []),
    ...(pushEnabled
      ? [
          {
            id: 'notify',
            label: 'Bật thông báo nhắc việc',
            done: pushState(signedIn) === 'on',
            open: () => onOpenSettings('notifications'),
          },
        ]
      : []),
  ];
  const items = checks.map((i) => ({ ...i, done: i.done || marked.has(i.id) }));
  const doneCount = items.filter((i) => i.done).length;
  const allDone = doneCount === items.length;
  // While the account loads on opening, items would show undone and then tick themselves.
  const settling = cloudEnabled && (cloud.status === 'loading' || (!cloud.user && wasSignedIn()));

  // Everything done once: the list is not needed again, on any device.
  useEffect(() => {
    if (allDone && !settling && !starter.hidden) save({ ...starter, hidden: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDone, settling]);

  if (starter.hidden || allDone || settling) return null;

  return (
    <div className="card starter">
      <div className="starter-head">
        <h3 className="card-title">
          <ListChecks size={18} aria-hidden="true" /> Bắt đầu ({doneCount}/{items.length})
        </h3>
        <button type="button" className="link-button" onClick={() => save({ ...starter, hidden: true })}>
          Ẩn danh sách
        </button>
      </div>
      <ul className="starter-list">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={item.done ? 'done' : ''}
              disabled={item.done || !item.open}
              onClick={item.open}
            >
              {item.done ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
              <span>{item.label}</span>
              {!item.done && item.open && <ChevronRight size={16} aria-hidden="true" className="chevron" />}
            </button>
            {!item.done && (
              <button
                type="button"
                className="starter-mark"
                onClick={() => save({ ...starter, done: [...marked, item.id] })}
              >
                Xong rồi
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
