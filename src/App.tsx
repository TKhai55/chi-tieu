import { Banknote, ChartColumn, CircleHelp, CloudAlert, LifeBuoy, PiggyBank, ReceiptText, Settings, Wallet, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { foldAdjustments } from './balances';
import { syncPush } from './push';
import { daysSinceBackup } from './backup';
import { useDialogs } from './components/Dialogs';
import { todayISO } from './dates';
import { parseEntryUrl } from './entryUrl';
import { formatVND } from './format';
import { applyCardFees } from './statements';
import { applyInstallmentFees } from './installments';
import { formatWeekdayDate, lastSalary, salaryReminder } from './payday';
import { activeSources } from './sources';
import { addTransaction, type TransactionInput } from './transactions';
import type { AppData } from './types';
import BudgetPage from './components/BudgetPage';
import { ConflictCard, SyncIcon } from './components/CloudSettings';
import { DataPasswordPrompt, RecoveryCodeDialog } from './components/DataPassword';
import Onboarding from './components/Onboarding';
import StarterChecklist from './components/StarterChecklist';
import { needsOnboarding } from './onboarding';
import SettingsPage, { type SettingsScreen } from './components/SettingsPage';
import type { GuideTopic } from './components/Guide';
import SourcesPage from './components/SourcesPage';
import StatsPage from './components/StatsPage';
import TransactionsPage from './components/TransactionsPage';
import { YearReviewBanner } from './components/YearReview';
import type { RangeState } from './ranges';
import { useAppData } from './useAppData';
import { useCloud } from './useCloud';

const TABS = [
  { id: 'transactions', label: 'Giao dịch', Icon: ReceiptText },
  { id: 'budget', label: 'Budget', Icon: PiggyBank },
  { id: 'stats', label: 'Thống kê', Icon: ChartColumn },
  { id: 'accounts', label: 'Tài khoản', Icon: Wallet },
  { id: 'settings', label: 'Cài đặt', Icon: Settings },
] as const;

type TabId = (typeof TABS)[number]['id'];

const SALARY_DISMISS_KEY = 'expense-app:salary-reminder-dismissed';

/** "Để sau" hides the salary reminder until tomorrow (per device; storage may be unavailable). */
function dismissedToday(): boolean {
  try {
    return window.localStorage.getItem(SALARY_DISMISS_KEY) === todayISO();
  } catch {
    return false;
  }
}

function salaryPrefill(data: AppData): TransactionInput {
  const last = lastSalary(data);
  const active = activeSources(data);
  const lastSource = active.find((s) => s.id === last?.sourceId);
  return {
    type: 'income',
    amount: last?.amount ?? 0,
    date: todayISO(),
    categoryId: last?.categoryId ?? 'salary',
    sourceId: (lastSource ?? active.find((s) => s.kind === 'bank') ?? active[0])?.id ?? '',
    note: '',
  };
}

/** Nag about backups once there is something worth losing. */
const BACKUP_NUDGE_MIN_TRANSACTIONS = 10;
const BACKUP_NUDGE_DAYS = 30;

/** The guide topic each tab's "?" opens. */
const HELP_TOPIC: Partial<Record<TabId, GuideTopic>> = {
  transactions: 'record',
  budget: 'budget',
  stats: 'stats',
  accounts: 'start',
};

/** Wait for a pause in editing before sending the reminder schedule. */
const PUSH_SYNC_DELAY_MS = 3000;

export default function App() {
  const { data, setData, saveError, corruptBackupKey, loaded } = useAppData();
  const cloud = useCloud(data, setData, loaded);
  const [tab, setTab] = useState<TabId>('transactions');
  /** Stats opened on a given range (the year-end card), instead of the one last chosen. */
  const [statsRange, setStatsRange] = useState<RangeState | null>(null);
  // Opening Settings on a given screen (from the sync icon); the key remounts the page.
  const [settingsScreen, setSettingsScreen] = useState<{ screen: SettingsScreen; key: number; topic?: GuideTopic }>({
    screen: 'root',
    key: 0,
  });
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  const [recoveryNudgeDismissed, setRecoveryNudgeDismissed] = useState(false);
  /** The first-run screen was left to sign in or restore; it comes back on the next open if still empty. */
  const [onboardingDeferred, setOnboardingDeferred] = useState(false);
  const openSettings = (screen: SettingsScreen, topic?: GuideTopic) => {
    setSettingsScreen((s) => ({ screen, key: s.key + 1, topic }));
    setTab('settings');
  };
  const [salaryDismissed, setSalaryDismissed] = useState(dismissedToday);
  const [prefill, setPrefill] = useState<TransactionInput | null>(null);
  const { toast } = useDialogs();

  // Notifications on: keep the reminder schedule on the server in step with the data.
  const signedIn = !!cloud.user?.verified;
  const { engine } = cloud;
  useEffect(() => {
    if (!signedIn) return;
    const timer = window.setTimeout(() => {
      syncPush(data, async () => (await engine()).idToken()).catch(() => undefined);
    }, PUSH_SYNC_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [data, signedIn, engine]);

  // Fixed per-statement fees (e.g. MoMo pay-later 30k) for periods that had spending.
  useEffect(() => {
    // Balance adjustments saved before they were folded per week: fold them once.
    if (foldAdjustments(data) !== data) setData((current) => foldAdjustments(current));
    const today = todayISO();
    // Monthly instalment fees for parts billed since the last open.
    if (applyInstallmentFees(data, today).charged > 0) setData((current) => applyInstallmentFees(current, today).data);
    const { charged } = applyCardFees(data, today);
    if (charged.length === 0) return;
    setData((current) => applyCardFees(current, today).data);
    toast(
      charged.length === 1
        ? `Đã tự ghi phí kỳ ${formatVND(charged[0].amount)} cho ${charged[0].card.name}`
        : `Đã tự ghi phí kỳ cho ${charged.length} thẻ/ví`,
    );
    // Once per app start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Quick-entry links (?add=… / ?template=…): open the form prefilled, or save with save=1.
  useEffect(() => {
    const entry = parseEntryUrl(window.location.search, data, todayISO());
    if (!entry) return;
    window.history.replaceState(null, '', window.location.pathname);
    setTab('transactions');
    if (entry.save) {
      try {
        setData(addTransaction(data, entry.input));
        toast('Đã ghi giao dịch từ link nhập nhanh');
        return;
      } catch {
        // Incomplete: fall through to the form so the missing parts can be filled in.
      }
    }
    setPrefill(entry.input);
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const clearPrefill = useCallback(() => setPrefill(null), []);
  const reminder =
    !salaryDismissed && (tab === 'transactions' || tab === 'budget')
      ? salaryReminder(data, todayISO())
      : null;
  const since = daysSinceBackup(data);
  // Signed in: the cloud copy covers losing the phone, so no nagging about file backups.
  const showBackupNudge =
    !cloud.user &&
    !reminder &&
    !nudgeDismissed &&
    tab === 'transactions' &&
    data.transactions.length >= BACKUP_NUDGE_MIN_TRANSACTIONS &&
    (since === null || since > BACKUP_NUDGE_DAYS);

  return (
    <>
      <main className="app">
        <header className="page-header">
          <h1>{TABS.find((t) => t.id === tab)?.label}</h1>
          {HELP_TOPIC[tab] && (
            <button
              type="button"
              className="icon-button help-button"
              aria-label="Hướng dẫn cho trang này"
              onClick={() => openSettings('guide', HELP_TOPIC[tab])}
            >
              <CircleHelp size={20} />
            </button>
          )}
          {cloud.user && cloud.status !== 'idle' && (
            <button
              type="button"
              className={`icon-button sync-indicator ${cloud.status}`}
              aria-label="Tài khoản & đồng bộ"
              onClick={() => {
                setSettingsScreen((s) => ({ screen: 'cloud', key: s.key + 1 }));
                setTab('settings');
              }}
            >
              <SyncIcon status={cloud.status} size={20} />
            </button>
          )}
        </header>
        <ConflictCard cloud={cloud} />
        {/* On the account screen the same form is already shown in the page. */}
        <DataPasswordPrompt cloud={cloud} hidden={tab === 'settings'} />
        <RecoveryCodeDialog cloud={cloud} />
        {needsOnboarding(data) && !onboardingDeferred && (
          <Onboarding
            data={data}
            onChange={setData}
            onSignIn={() => {
              setOnboardingDeferred(true);
              openSettings('cloud');
            }}
            onRestore={() => {
              setOnboardingDeferred(true);
              openSettings('backup');
            }}
            onGuide={() => openSettings('guide')}
          />
        )}
        {cloud.user && cloud.status === 'synced' && !cloud.hasRecovery && tab === 'transactions' && !recoveryNudgeDismissed && (
          <div className="nudge">
            <LifeBuoy size={20} aria-hidden="true" />
            <span>Chưa có mã khôi phục: quên mật khẩu dữ liệu sẽ không mở lại được dữ liệu trên mây.</span>
            <button
              type="button"
              className="nudge-action"
              onClick={() => {
                setSettingsScreen((s) => ({ screen: 'cloud', key: s.key + 1 }));
                setTab('settings');
              }}
            >
              Tạo mã
            </button>
            <button type="button" className="icon-button nudge-close" aria-label="Đóng" onClick={() => setRecoveryNudgeDismissed(true)}>
              <X size={16} />
            </button>
          </div>
        )}
        {saveError && <p className="message error">{saveError}</p>}
        {corruptBackupKey && (
          <p className="message error">
            Dữ liệu cũ không đọc được nên app bắt đầu lại từ đầu. Bản gốc vẫn được giữ trong máy (
            {corruptBackupKey}).
          </p>
        )}
        {reminder && (
          <div className="nudge salary">
            <Banknote size={20} aria-hidden="true" />
            <span>
              {reminder.due
                ? `Đã tới ngày lương (${formatWeekdayDate(reminder.payday.expected)}). Nhận lương chưa?`
                : reminder.payday.reason
                  ? `Ngày ${reminder.payday.nominal.slice(8)}/${reminder.payday.nominal.slice(5, 7)} là ${reminder.payday.reason}, lương có thể về sớm vào ${formatWeekdayDate(reminder.payday.expected)}.`
                  : `Sắp tới ngày lương (${formatWeekdayDate(reminder.payday.expected)}).`}
            </span>
            <button
              type="button"
              className="nudge-action"
              onClick={() => {
                setPrefill(salaryPrefill(data));
                setTab('transactions');
              }}
            >
              Nhập lương
            </button>
            <button
              type="button"
              className="icon-button nudge-close"
              aria-label="Để sau"
              onClick={() => {
                try {
                  window.localStorage.setItem(SALARY_DISMISS_KEY, todayISO());
                } catch {
                  // Without storage it just hides for this session.
                }
                setSalaryDismissed(true);
              }}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {showBackupNudge && (
          <div className="nudge">
            <CloudAlert size={20} aria-hidden="true" />
            <span>
              {since === null ? 'Bạn chưa sao lưu dữ liệu lần nào.' : `Đã ${since} ngày chưa sao lưu.`}
            </span>
            <button type="button" className="nudge-action" onClick={() => setTab('settings')}>
              Sao lưu
            </button>
            <button
              type="button"
              className="icon-button nudge-close"
              aria-label="Đóng"
              onClick={() => setNudgeDismissed(true)}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {tab === 'transactions' && !needsOnboarding(data) && (
          <StarterChecklist
            data={data}
            onChange={setData}
            cloud={cloud}
            onOpenAccounts={() => setTab('accounts')}
            onOpenSettings={(screen) => openSettings(screen)}
          />
        )}
        {tab === 'transactions' && (
          <YearReviewBanner
            data={data}
            today={todayISO()}
            onOpen={(year) => {
              setStatsRange({ kind: 'year', anchor: `${year}-12-31` });
              setTab('stats');
            }}
          />
        )}
        {tab === 'transactions' && (
          <TransactionsPage
            data={data}
            onChange={setData}
            prefill={prefill}
            onPrefillUsed={clearPrefill}
          />
        )}
        {tab === 'budget' && <BudgetPage data={data} onChange={setData} />}
        {tab === 'stats' && <StatsPage data={data} onChange={setData} initialRange={statsRange} />}
        {tab === 'accounts' && (
          <SourcesPage
            data={data}
            onChange={setData}
            onStartTransaction={(input) => {
              setPrefill(input);
              setTab('transactions');
            }}
          />
        )}
        {tab === 'settings' && (
          <SettingsPage
            key={settingsScreen.key}
            data={data}
            onChange={setData}
            cloud={cloud}
            initialScreen={settingsScreen.screen}
            initialTopic={settingsScreen.topic}
          />
        )}
      </main>
      <nav className="tab-bar">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? 'active' : ''}
            onClick={() => {
              if (t.id === 'settings' && settingsScreen.screen !== 'root') {
                setSettingsScreen((s) => ({ screen: 'root', key: s.key + 1 }));
              }
              setStatsRange(null);
              setTab(t.id);
            }}
          >
            <t.Icon size={22} aria-hidden="true" />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
