import PasswordInput from './PasswordInput';
import { DataPasswordChange, DataPasswordGate, RecoveryCodeSetting } from './DataPassword';
import { CloudCheck, CloudOff, CloudUpload, KeyRound, LogOut, MailCheck, RefreshCw, ShieldCheck, Trash2, TriangleAlert } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { Cloud, SyncStatus } from '../useCloud';
import { useDialogs } from './Dialogs';

/** One line for the sync state, used here and in the settings list. */
export function syncLabel(cloud: Pick<Cloud, 'user' | 'status' | 'error'>): string {
  if (!cloud.user) return 'Chưa đăng nhập · dữ liệu chỉ nằm trên máy này';
  const labels: Record<SyncStatus, string> = {
    idle: cloud.user.email,
    loading: 'Đang tải dữ liệu trên mây…',
    synced: 'Đã đồng bộ',
    pending: 'Đang đồng bộ…',
    offline: 'Chưa có mạng · sẽ tự đồng bộ khi có mạng',
    error: cloud.error ?? 'Lỗi đồng bộ',
    unverified: 'Chưa xác minh email',
    locked: 'Cần nhập mật khẩu dữ liệu',
    setup: 'Cần tạo mật khẩu dữ liệu',
  };
  return cloud.status === 'idle' ? labels.idle : `${cloud.user.email} · ${labels[cloud.status]}`;
}

export function SyncIcon({ status, size = 18 }: { status: SyncStatus; size?: number }) {
  if (status === 'synced') return <CloudCheck size={size} aria-hidden="true" />;
  if (status === 'pending' || status === 'loading') return <CloudUpload size={size} aria-hidden="true" />;
  if (status === 'offline') return <CloudOff size={size} aria-hidden="true" />;
  return <TriangleAlert size={size} aria-hidden="true" />;
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** What is stored, where, and who can see it. Plain words, for anyone invited to use the app. */
function PrivacyInfo() {
  return (
    <div className="card privacy">
      <p>
        <strong>Lưu gì:</strong> đúng những gì bạn nhập (giao dịch, tài khoản, budget, cài đặt), cùng email và tên
        tài khoản dùng để đăng nhập. App không thu thập vị trí, danh bạ hay theo dõi quảng cáo.
      </p>
      <p>
        <strong>Ở đâu:</strong> Google Firebase, máy chủ ở Singapore. Dữ liệu được mã hoá khi gửi đi (HTTPS) và khi
        lưu trên máy chủ Google.
      </p>
      <p>
        <strong>Ai xem được:</strong> chỉ bạn. Giao dịch và cài đặt được mã hoá đầu-cuối bằng mật khẩu dữ liệu ngay
        trên máy trước khi gửi đi; người quản lý app (chủ project Firebase) chỉ thấy chuỗi đã mã hoá, cùng email đăng
        nhập, số lượng và thời điểm giao dịch thay đổi. Nội dung nhắc gửi thông báo cũng được mã hoá. Dữ liệu không
        bị bán hay chia sẻ cho ai.
      </p>
      <p>
        <strong>Xoá:</strong> nút "Xoá tài khoản" xoá toàn bộ dữ liệu của bạn trên mây và tài khoản đăng nhập. Dữ
        liệu trên máy đang dùng vẫn giữ lại.
      </p>
    </div>
  );
}

/** Sign in / out and see the sync state (Cài đặt → Tài khoản & đồng bộ). */
export default function CloudSettings({ cloud }: { cloud: Cloud }) {
  const { confirm, toast } = useDialogs();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (done) toast(done);
    } catch (e) {
      const { errorMessage } = await import('../cloud');
      const message = errorMessage(e);
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  }

  const user = cloud.user;
  let body: ReactNode;

  if (!user) {
    body = (
      <>
        <div className="card form">
          <p className="muted">
            Đăng nhập để dữ liệu tự lưu lên mây (Firebase) theo tài khoản: đổi máy hay cài lại vẫn còn, và dùng
            chung trên iPhone, Android, máy tính. Không đăng nhập thì app vẫn chạy như cũ, dữ liệu chỉ nằm trên
            máy này.
          </p>
          <button
            type="button"
            className="google-button"
            disabled={busy}
            onClick={() => run(async () => (await cloud.engine()).signInGoogle())}
          >
            <GoogleMark /> Đăng nhập bằng Google
          </button>
        </div>
        <h3 className="cloud-or">hoặc dùng email</h3>
        <form
          className="card form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void run(async () => (await cloud.engine()).signIn(email, password));
          }}
        >
          <input type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <PasswordInput
            autoComplete="current-password"
            placeholder="Mật khẩu (ít nhất 6 ký tự)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className="two-cols">
            <button type="submit" className="primary" disabled={busy}>
              Đăng nhập
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => (await cloud.engine()).signUp(email, password), 'Đã tạo tài khoản, kiểm tra email để xác minh')
              }
            >
              Tạo tài khoản
            </button>
          </div>
          <button
            type="button"
            className="link-button"
            disabled={busy}
            onClick={() => {
              if (!email.trim()) {
                setError('Nhập email trước rồi bấm "Quên mật khẩu".');
                return;
              }
              void run(async () => (await cloud.engine()).resetPassword(email), 'Đã gửi email đặt lại mật khẩu');
            }}
          >
            Quên mật khẩu?
          </button>
        </form>
      </>
    );
  } else if (cloud.status === 'setup' || cloud.status === 'locked') {
    body = <DataPasswordGate cloud={cloud} />;
  } else if (cloud.status === 'unverified') {
    body = (
      <div className="card form">
        <p>
          <MailCheck size={18} aria-hidden="true" /> Đã gửi email xác minh tới <strong>{user.email}</strong>. Mở
          email, bấm link xác minh rồi quay lại đây bấm "Tôi đã xác minh". Không thấy thì xem trong thư rác.
        </p>
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const ok = await (await cloud.engine()).checkVerified();
              if (!ok) throw { message: 'Email vẫn chưa được xác minh.' };
            })
          }
        >
          <RefreshCw size={16} aria-hidden="true" /> Tôi đã xác minh
        </button>
        <button type="button" disabled={busy} onClick={() => run(async () => (await cloud.engine()).resendVerification(), 'Đã gửi lại email')}>
          Gửi lại email
        </button>
        <button type="button" disabled={busy} onClick={() => run(async () => (await cloud.engine()).signOut())}>
          <LogOut size={16} aria-hidden="true" /> Đăng xuất
        </button>
      </div>
    );
  } else {
    body = (
      <>
        <div className="card form">
          <div className="cloud-account">
            <div>
              <strong>{user.name || user.email}</strong>
              {user.name && <div className="muted">{user.email}</div>}
            </div>
          </div>
          <p className={`cloud-status ${cloud.status}`}>
            <SyncIcon status={cloud.status} /> {syncLabel(cloud).replace(`${user.email} · `, '')}
          </p>
          <p className="muted">
            Mọi thay đổi tự lưu lên mây, đã mã hoá: không ai đọc được, kể cả người quản lý máy chủ. Mất mạng vẫn
            ghi bình thường, có mạng lại app tự gửi lên. Máy khác đăng nhập cùng tài khoản sẽ thấy cùng dữ liệu.
          </p>
        </div>

        <RecoveryCodeSetting cloud={cloud} />
        <DataPasswordChange cloud={cloud} />

        {user.hasGoogle && !passwordOpen && (
          <button type="button" className="link-button password-toggle" onClick={() => setPasswordOpen(true)}>
            <KeyRound size={14} aria-hidden="true" />
            {user.hasPassword ? 'Đổi mật khẩu đăng nhập bằng email' : 'Đặt mật khẩu dự phòng (đăng nhập bằng email)'}
          </button>
        )}
        {user.hasGoogle && passwordOpen && (
          <>
            <h3>{user.hasPassword ? 'Đổi mật khẩu' : 'Đặt mật khẩu (dự phòng)'}</h3>
            <form
              className="card form"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void run(async () => {
                  await (await cloud.engine()).setPassword(newPassword);
                  setNewPassword('');
                  setPasswordOpen(false);
                }, 'Đã lưu mật khẩu');
              }}
            >
              <p className="muted">
                Để đăng nhập bằng {user.email} + mật khẩu khi đăng nhập Google trên iPhone bị lỗi.
              </p>
              <PasswordInput
                autoComplete="new-password"
                placeholder="Mật khẩu mới (ít nhất 6 ký tự)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <div className="two-cols">
                <button type="submit" className="primary" disabled={busy || newPassword.length < 6}>
                  <KeyRound size={16} aria-hidden="true" /> Lưu mật khẩu
                </button>
                <button type="button" onClick={() => setPasswordOpen(false)}>
                  Huỷ
                </button>
              </div>
            </form>
          </>
        )}

        <button
          type="button"
          className="block ghost"
          disabled={busy}
          onClick={async () => {
            const ok = await confirm({
              title: 'Đăng xuất?',
              message: 'Dữ liệu vẫn giữ trên máy này nhưng không đồng bộ nữa. Đăng nhập lại để đồng bộ tiếp.',
              confirmLabel: 'Đăng xuất',
            });
            if (ok) void run(async () => (await cloud.engine()).signOut(), 'Đã đăng xuất');
          }}
        >
          <LogOut size={16} aria-hidden="true" /> Đăng xuất
        </button>
      </>
    );
  }

  return (
    <>
      {(error || (cloud.status === 'error' && cloud.error)) && <p className="message error">{error ?? cloud.error}</p>}
      {body}
      <button type="button" className="link-button privacy-toggle" aria-expanded={privacyOpen} onClick={() => setPrivacyOpen(!privacyOpen)}>
        <ShieldCheck size={14} aria-hidden="true" /> Dữ liệu &amp; quyền riêng tư
      </button>
      {privacyOpen && (
        <>
          <PrivacyInfo />
          {user && (
            <button
              type="button"
              className="danger block"
              disabled={busy}
              onClick={async () => {
                const ok = await confirm({
                  title: 'Xoá tài khoản?',
                  message:
                    'Xoá toàn bộ dữ liệu của bạn trên mây và tài khoản đăng nhập, không khôi phục được. Dữ liệu trên máy này vẫn giữ; máy khác đang đăng nhập sẽ ngừng đồng bộ.',
                  confirmLabel: 'Xoá tài khoản',
                  destructive: true,
                });
                if (ok) void run(async () => (await cloud.engine()).deleteAccount(), 'Đã xoá tài khoản và dữ liệu trên mây');
              }}
            >
              <Trash2 size={16} aria-hidden="true" /> Xoá tài khoản
            </button>
          )}
        </>
      )}
    </>
  );
}

/**
 * First sign-in on a device that already has data, for an account that has data too:
 * pick which copy to keep.
 */
export function ConflictCard({ cloud }: { cloud: Cloud }) {
  const { confirm } = useDialogs();
  if (!cloud.conflict) return null;
  const { cloudTransactions, deviceTransactions } = cloud.conflict;
  return (
    <div className="card form conflict-card">
      <h3 className="card-title">
        <CloudUpload size={18} aria-hidden="true" /> Chọn dữ liệu để đồng bộ
      </h3>
      <p>
        Tài khoản này đã có dữ liệu trên mây ({cloudTransactions} giao dịch), máy này cũng có dữ liệu riêng (
        {deviceTransactions} giao dịch). Giữ bên nào?
      </p>
      <button type="button" className="primary" onClick={async () => (await cloud.engine()).resolveConflict('cloud')}>
        Dùng dữ liệu trên mây
      </button>
      <p className="muted">Dữ liệu cũ của máy này vẫn được cất một bản trong máy.</p>
      <button
        type="button"
        className="danger"
        onClick={async () => {
          const ok = await confirm({
            title: 'Ghi đè dữ liệu trên mây?',
            message: `${cloudTransactions} giao dịch trên mây sẽ bị thay bằng dữ liệu của máy này.`,
            confirmLabel: 'Ghi đè',
            destructive: true,
          });
          if (ok) (await cloud.engine()).resolveConflict('device');
        }}
      >
        Dùng dữ liệu máy này (ghi đè lên mây)
      </button>
      <button type="button" onClick={async () => (await cloud.engine()).signOut()}>
        Huỷ, đăng xuất
      </button>
    </div>
  );
}
