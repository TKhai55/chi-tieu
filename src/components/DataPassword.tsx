import PasswordInput from './PasswordInput';
import { Check, KeyRound, LockKeyhole, LogOut, ShieldCheck, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { Cloud } from '../useCloud';
import { isStrongPassword, passwordChecks, WrongPasswordError } from '../vault';
import { useDialogs } from './Dialogs';

function useAction() {
  const { toast } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (done) toast(done);
    } catch (e) {
      if (e instanceof WrongPasswordError) setError(e.message);
      else {
        const { errorMessage } = await import('../cloud');
        setError(errorMessage(e) || 'Không thực hiện được, thử lại sau.');
      }
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

/** Two password boxes that must match, with what the password still needs. */
function NewPassword({ value, onChange }: { value: [string, string]; onChange: (v: [string, string]) => void }) {
  return (
    <>
      <PasswordInput
        autoComplete="new-password"
        placeholder="Mật khẩu dữ liệu"
        value={value[0]}
        onChange={(e) => onChange([e.target.value, value[1]])}
      />
      <ul className="password-checks" aria-live="polite">
        {passwordChecks(value[0]).map((c) => (
          <li key={c.label} className={c.ok ? 'text-good' : 'muted'}>
            {c.ok ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />} {c.label}
          </li>
        ))}
      </ul>
      <p className="muted form-note">
        Dễ nhất: để iPhone gợi ý "mật khẩu mạnh" và tự lưu vào Mật khẩu / iCloud Keychain. Hoặc dùng một câu dài,
        không dấu, ví dụ "Toi an pho 3 lan/tuan".
      </p>
      <PasswordInput
        autoComplete="new-password"
        placeholder="Nhập lại mật khẩu dữ liệu"
        value={value[1]}
        onChange={(e) => onChange([value[0], e.target.value])}
      />
    </>
  );
}

const valid = ([a, b]: [string, string]) => isStrongPassword(a) && a === b;

/**
 * Hidden account name for the password manager: the data password is saved as its own entry
 * ("Mật khẩu dữ liệu · email"), not over the sign-in password of the same email.
 */
function KeychainName({ cloud }: { cloud: Cloud }) {
  return (
    <input
      className="visually-hidden"
      type="text"
      autoComplete="username"
      tabIndex={-1}
      aria-hidden="true"
      readOnly
      value={`Mật khẩu dữ liệu · ${cloud.user?.email ?? ''}`}
    />
  );
}

/** Shown while the account has no data password yet, or this device has not opened it. */
export function DataPasswordGate({ cloud }: { cloud: Cloud }) {
  const { confirm } = useDialogs();
  const { busy, error, run } = useAction();
  const [created, setCreated] = useState<[string, string]>(['', '']);
  const [password, setPassword] = useState('');
  const [forgot, setForgot] = useState(false);
  const [saved, setSaved] = useState(false);
  const setup = cloud.status === 'setup';

  if (setup || forgot) {
    return (
      <form
        className="card form"
        onSubmit={async (e: FormEvent) => {
          e.preventDefault();
          if (forgot) {
            const ok = await confirm({
              title: 'Tạo mật khẩu dữ liệu mới?',
              message:
                'Bản trên mây (mã hoá bằng mật khẩu cũ) sẽ bị xoá và tải lên lại từ máy này. Dữ liệu chỉ có trên máy khác mà chưa có ở đây sẽ mất.',
              confirmLabel: 'Xoá và tải lên lại',
              destructive: true,
            });
            if (!ok) return;
          }
          void run(async () => {
            const engine = await cloud.engine();
            await (forgot ? engine.resetDataPassword(created[0]) : engine.setupDataPassword(created[0]));
          }, 'Đã bật mã hoá dữ liệu');
        }}
      >
        <h3>
          <ShieldCheck size={18} aria-hidden="true" /> {forgot ? 'Mật khẩu dữ liệu mới' : 'Tạo mật khẩu dữ liệu'}
        </h3>
        <p className="muted">
          Dữ liệu được mã hoá ngay trên máy trước khi lưu lên mây: không ai đọc được, kể cả người quản lý máy chủ.
          Máy mới đăng nhập sẽ hỏi mật khẩu này một lần.
        </p>
        <p className="text-danger">
          Quên mật khẩu dữ liệu thì bản trên mây không mở được (dữ liệu trên máy vẫn còn và tải lên lại được). Hãy
          ghi lại ở nơi an toàn. Đây không phải mật khẩu đăng nhập.
        </p>
        <KeychainName cloud={cloud} />
        <NewPassword value={created} onChange={setCreated} />
        {created[1] && created[0] !== created[1] && <p className="text-danger">Hai lần nhập chưa khớp.</p>}
        <label className="checkbox">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          <span className="checkbox-text">Tôi đã lưu mật khẩu này ở nơi an toàn (Mật khẩu / iCloud Keychain, sổ tay…)</span>
        </label>
        {error && <p className="text-danger">{error}</p>}
        <button type="submit" className="primary" disabled={busy || !valid(created) || !saved}>
          <LockKeyhole size={16} aria-hidden="true" /> {busy ? 'Đang mã hoá…' : 'Bật mã hoá'}
        </button>
        {forgot && (
          <button type="button" disabled={busy} onClick={() => setForgot(false)}>
            Quay lại nhập mật khẩu
          </button>
        )}
      </form>
    );
  }

  return (
    <form
      className="card form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void run(async () => (await cloud.engine()).unlock(password), 'Đã mở dữ liệu');
      }}
    >
      <h3>
        <LockKeyhole size={18} aria-hidden="true" /> Nhập mật khẩu dữ liệu
      </h3>
      <p className="muted">Dữ liệu trên mây đã được mã hoá. Nhập mật khẩu dữ liệu một lần để máy này đồng bộ.</p>
      <KeychainName cloud={cloud} />
      <PasswordInput
        autoComplete="current-password"
        placeholder="Mật khẩu dữ liệu"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error && <p className="text-danger">{error}</p>}
      <button type="submit" className="primary" disabled={busy || !password}>
        <KeyRound size={16} aria-hidden="true" /> {busy ? 'Đang mở…' : 'Mở dữ liệu'}
      </button>
      <button type="button" className="link-button" disabled={busy} onClick={() => setForgot(true)}>
        Quên mật khẩu dữ liệu?
      </button>
      <button type="button" disabled={busy} onClick={() => run(async () => (await cloud.engine()).signOut())}>
        <LogOut size={16} aria-hidden="true" /> Đăng xuất
      </button>
    </form>
  );
}

/** Folded form to change the data password (the data itself is not re-encrypted). */
export function DataPasswordChange({ cloud }: { cloud: Cloud }) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState<[string, string]>(['', '']);
  if (!open) {
    return (
      <button type="button" className="link-button password-toggle" onClick={() => setOpen(true)}>
        <ShieldCheck size={14} aria-hidden="true" /> Đổi mật khẩu dữ liệu
      </button>
    );
  }
  return (
    <form
      className="card form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void run(async () => {
          await (await cloud.engine()).changeDataPassword(current, next[0]);
          setOpen(false);
          setCurrent('');
          setNext(['', '']);
        }, 'Đã đổi mật khẩu dữ liệu');
      }}
    >
      <h3>Đổi mật khẩu dữ liệu</h3>
      <KeychainName cloud={cloud} />
      <PasswordInput
        autoComplete="current-password"
        placeholder="Mật khẩu dữ liệu hiện tại"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
      />
      <NewPassword value={next} onChange={setNext} />
      {error && <p className="text-danger">{error}</p>}
      <div className="two-cols">
        <button type="submit" className="primary" disabled={busy || !current || !valid(next)}>
          Lưu
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          Huỷ
        </button>
      </div>
    </form>
  );
}

/**
 * Pops up as soon as the account needs its data password (first time, or a new device), so
 * nobody has to find it in Settings. "Để sau" keeps the app usable on this device unsynced.
 */
export function DataPasswordPrompt({ cloud, hidden }: { cloud: Cloud; hidden?: boolean }) {
  const [later, setLater] = useState(false);
  if (hidden || later || !cloud.user || (cloud.status !== 'setup' && cloud.status !== 'locked')) return null;
  return (
    <div className="dialog-backdrop password-prompt-backdrop">
      <div className="password-prompt" role="dialog" aria-modal="true" aria-label="Mật khẩu dữ liệu">
        <DataPasswordGate cloud={cloud} />
        <button type="button" className="link-button password-later" onClick={() => setLater(true)}>
          Để sau (máy này tạm chưa đồng bộ)
        </button>
      </div>
    </div>
  );
}
