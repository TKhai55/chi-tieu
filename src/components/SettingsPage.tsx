import {
  Bell,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Cloud as CloudIcon,
  CloudOff,
  CloudUpload,
  RotateCcw,
  Tags,
  Repeat,
  Trash2,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { daysSinceBackup } from '../backup';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../categories';
import { parseISODate, todayISO } from '../dates';
import { IconBadge } from '../icons';
import { expectedPayday, formatWeekdayDate } from '../payday';
import { formatPeriod, periodOf, setPeriodStartDay, shiftKey } from '../periods';
import { createDefaultData } from '../storage';
import { ACCENTS, loadTheme, saveTheme, type ThemeMode, type ThemePrefs } from '../theme';
import type { AppData, PaydayShift } from '../types';
import type { Cloud } from '../useCloud';
import CloudSettings, { syncLabel } from './CloudSettings';
import Guide, { type GuideTopic } from './Guide';
import NotificationSettings, { pushLabel } from './NotificationSettings';
import { pushState } from '../push';
import { cloudEnabled } from '../firebaseConfig';
import BackupCard from './BackupCard';
import ImportCard from './ImportCard';
import CategoriesPage from './CategoriesPage';
import { useDialogs } from './Dialogs';
import InfoTip from './InfoTip';
import RecurringSettings from './RecurringSettings';
import TemplatesSettings from './TemplatesSettings';

interface Props {
  data: AppData;
  onChange: (data: AppData) => void;
}

type Screen = 'root' | 'guide' | 'cloud' | 'notifications' | 'period' | 'categories' | 'templates' | 'recurring' | 'backup' | 'reset';

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

const SHIFT_OPTIONS: { id: PaydayShift; label: string }[] = [
  { id: 'before', label: 'Nhận sớm, vào ngày làm việc trước đó' },
  { id: 'after', label: 'Nhận muộn, vào ngày làm việc sau đó' },
  { id: 'none', label: 'Vẫn đúng ngày' },
];

const THEME_MODES: { id: ThemeMode; label: string }[] = [
  { id: 'system', label: 'Theo máy' },
  { id: 'light', label: 'Sáng' },
  { id: 'dark', label: 'Tối' },
];

function SettingsRow({
  icon,
  color,
  title,
  subtitle,
  onClick,
}: {
  icon: LucideIcon;
  color: string;
  title: string;
  subtitle: ReactNode;
  onClick: () => void;
}) {
  return (
    <li>
      <button type="button" className="settings-row" onClick={onClick}>
        <IconBadge style={{ Icon: icon, color }} size={34} />
        <div className="row-main">
          <div>{title}</div>
          <div className="muted">{subtitle}</div>
        </div>
        <ChevronRight size={18} className="chevron" aria-hidden="true" />
      </button>
    </li>
  );
}

function Appearance() {
  const [prefs, setPrefs] = useState<ThemePrefs>(loadTheme);
  const update = (next: ThemePrefs) => {
    setPrefs(next);
    saveTheme(next);
  };
  return (
    <section>
      <h2>Giao diện</h2>
      <div className="card form">
        <div className="segmented" role="group" aria-label="Chế độ sáng tối">
          {THEME_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className={prefs.mode === m.id ? 'active' : ''}
              onClick={() => update({ ...prefs, mode: m.id })}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="swatches" role="group" aria-label="Màu chủ đạo">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              type="button"
              className={`swatch-button ${prefs.accent === a.id ? 'selected' : ''}`}
              aria-pressed={prefs.accent === a.id}
              onClick={() => update({ ...prefs, accent: a.id })}
            >
              <span
                className="swatch-dot"
                style={{ background: `linear-gradient(135deg, ${a.colors[0]}, ${a.colors[1]})` }}
              />
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function PeriodSettings({ data, onChange }: Props) {
  const today = todayISO();
  const current = periodOf(data.settings, today);
  const nextPayday = expectedPayday(data, shiftKey(current.key, 1));
  return (
    <div className="card form">
      <label>
        <span>
          Ngày bắt đầu kỳ (ngày nhận lương)
          <InfoTip>
            Kỳ chi tiêu chạy từ ngày này đến hôm trước ngày này tháng sau. Tháng nào lương về sớm hay
            trễ, bấm vào kỳ ở tab Giao dịch để đổi riêng kỳ đó; khi nhập khoản thu Lương lệch ngày app
            cũng sẽ hỏi. Chọn 29–31 thì tháng ngắn hơn tính ngày cuối tháng.
          </InfoTip>
        </span>
        <select
          value={data.settings.periodStartDay}
          onChange={(e) =>
            onChange({ ...data, settings: setPeriodStartDay(data.settings, Number(e.target.value)) })
          }
        >
          {DAYS.map((d) => (
            <option key={d} value={d}>
              Ngày {d}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>
          Ngày lương rơi vào cuối tuần, lễ, Tết thì thường
          <InfoTip>
            Dùng để đoán ngày lương thật và nhắc nhập lương từ 2 ngày trước đó. Lễ gồm 1/1, 30/4, 1/5,
            2/9 và kỳ nghỉ Tết Âm lịch.
          </InfoTip>
        </span>
        <select
          value={data.settings.paydayShift}
          onChange={(e) =>
            onChange({
              ...data,
              settings: { ...data.settings, paydayShift: e.target.value as PaydayShift },
            })
          }
        >
          {SHIFT_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">
        Kỳ hiện tại: {formatPeriod(current)}. Lương kỳ tới dự kiến:{' '}
        <strong>{formatWeekdayDate(nextPayday.expected)}</strong>
        {nextPayday.reason && ` (ngày ${nextPayday.nominal.slice(8)} là ${nextPayday.reason})`}.
      </p>
      <label>
        <span>
          Bắt đầu dùng app từ ngày
          <InfoTip>
            Những ngày trước đó không có ghi chép, nên app không coi là "không tiêu gì" khi chia tiền tuần
            và dự kiến chi.
          </InfoTip>
        </span>
        <input
          type="date"
          value={data.settings.trackingStart ?? ''}
          max={today}
          onChange={(e) => {
            if (!parseISODate(e.target.value)) return;
            onChange({ ...data, settings: { ...data.settings, trackingStart: e.target.value } });
          }}
        />
      </label>
    </div>
  );
}

function ResetCard({ data, onChange }: Props) {
  const { confirm, toast } = useDialogs();
  async function resetAll() {
    const ok = await confirm({
      title: 'Xoá toàn bộ dữ liệu?',
      message:
        `Xoá ${data.transactions.length} giao dịch, tài khoản, budget và cài đặt để bắt đầu lại từ hôm nay. ` +
        'Nên xuất file sao lưu trước nếu còn cần.',
      confirmLabel: 'Xoá toàn bộ',
      destructive: true,
    });
    if (!ok) return;
    const previous = data;
    const fresh = createDefaultData();
    onChange({ ...fresh, settings: { ...fresh.settings, trackingStart: todayISO() } });
    toast({ text: 'Đã xoá toàn bộ dữ liệu', actionLabel: 'Hoàn tác', onAction: () => onChange(previous) });
  }
  return (
    <div className="card form">
      <p className="muted">
        Xoá dữ liệu nhập thử để bắt đầu dùng thật từ hôm nay. Có nút hoàn tác ngay sau khi xoá. Đang
        đăng nhập thì dữ liệu trên mây cũng bị xoá theo.
      </p>
      <button type="button" className="danger" onClick={resetAll}>
        <Trash2 size={16} aria-hidden="true" /> Xoá toàn bộ dữ liệu
      </button>
    </div>
  );
}

const TITLES: Record<Exclude<Screen, 'root'>, string> = {
  guide: 'Hướng dẫn sử dụng',
  cloud: 'Tài khoản & đồng bộ',
  notifications: 'Thông báo',
  period: 'Kỳ lương & ngày lương',
  categories: 'Danh mục',
  templates: 'Mẫu nhanh',
  recurring: 'Định kỳ',
  backup: 'Sao lưu, khôi phục, nhập Excel',
  reset: 'Bắt đầu lại',
};

export type SettingsScreen = Screen;

export default function SettingsPage({
  data,
  onChange,
  cloud,
  initialScreen = 'root',
  initialTopic,
}: Props & { cloud: Cloud; initialScreen?: Screen; initialTopic?: GuideTopic }) {
  const [screen, setScreen] = useState<Screen>(initialScreen);

  if (screen !== 'root') {
    return (
      <section>
        <button type="button" className="back-row" onClick={() => setScreen('root')}>
          <ChevronLeft size={20} aria-hidden="true" /> Cài đặt
        </button>
        <h2>{TITLES[screen]}</h2>
        {screen === 'guide' && <Guide focus={initialTopic} />}
        {screen === 'cloud' && <CloudSettings cloud={cloud} />}
        {screen === 'notifications' && <NotificationSettings data={data} cloud={cloud} />}
        {screen === 'period' && <PeriodSettings data={data} onChange={onChange} />}
        {screen === 'categories' && <CategoriesPage data={data} onChange={onChange} />}
        {screen === 'templates' && <TemplatesSettings data={data} onChange={onChange} />}
        {screen === 'recurring' && <RecurringSettings data={data} onChange={onChange} />}
        {screen === 'backup' && (
          <>
            <BackupCard data={data} onChange={onChange} synced={!!cloud.user} />
            <ImportCard data={data} onChange={onChange} />
          </>
        )}
        {screen === 'reset' && <ResetCard data={data} onChange={onChange} />}
      </section>
    );
  }

  const current = periodOf(data.settings, todayISO());
  const nextPayday = expectedPayday(data, shiftKey(current.key, 1));
  const since = daysSinceBackup(data);
  const customSubs = data.subcategories.filter((s) => !s.hidden).length;

  return (
    <>
      {/* Without a Firebase project configured the app runs on this device only. */}
      {cloudEnabled && (
        <section>
          <h2>Tài khoản</h2>
          <ul className="settings-list">
            <SettingsRow
              icon={cloud.user ? CloudIcon : CloudOff}
              color={cloud.user ? '#2f80ed' : '#95a5a6'}
              title={TITLES.cloud}
              subtitle={
                cloud.status === 'error' || cloud.status === 'unverified' ? (
                  <span className="text-danger">{syncLabel(cloud)}</span>
                ) : (
                  syncLabel(cloud)
                )
              }
              onClick={() => setScreen('cloud')}
            />
            <SettingsRow
              icon={Bell}
              color="#eb5757"
              title={TITLES.notifications}
              subtitle={pushLabel(pushState(!!cloud.user?.verified))}
              onClick={() => setScreen('notifications')}
            />
          </ul>
        </section>
      )}
      <Appearance />
      <section>
        <h2>Dữ liệu &amp; thói quen</h2>
        <ul className="settings-list">
          <SettingsRow
            icon={CalendarDays}
            color="#2f80ed"
            title={TITLES.period}
            subtitle={`Bắt đầu ngày ${data.settings.periodStartDay} · lương kỳ tới ${formatWeekdayDate(nextPayday.expected)}`}
            onClick={() => setScreen('period')}
          />
          <SettingsRow
            icon={Tags}
            color="#f2994a"
            title={TITLES.categories}
            subtitle={`${EXPENSE_CATEGORIES.length} mục chi, ${INCOME_CATEGORIES.length} mục thu, ${customSubs} mục con · nhóm budget`}
            onClick={() => setScreen('categories')}
          />
          <SettingsRow
            icon={Repeat}
            color="#9b51e0"
            title={TITLES.recurring}
            subtitle={
              data.recurring.length > 0
                ? `${data.recurring.length} khoản: tiền nhà, hoá đơn, Netflix…`
                : 'Tiền nhà, hoá đơn, Netflix, lương…'
            }
            onClick={() => setScreen('recurring')}
          />
          <SettingsRow
            icon={Zap}
            color="#f1c40f"
            title={TITLES.templates}
            subtitle={data.templates.length > 0 ? `${data.templates.length} mẫu` : 'Ghi giao dịch hay dùng bằng 1 chạm'}
            onClick={() => setScreen('templates')}
          />
          <SettingsRow
            icon={CloudUpload}
            color="#16a085"
            title={TITLES.backup}
            subtitle={
              cloud.user ? (
                `Đã có bản trên mây${since === null ? '' : ` · xuất file lần cuối ${since === 0 ? 'hôm nay' : `${since} ngày trước`}`}`
              ) : since === null ? (
                <span className="text-danger">Chưa sao lưu lần nào</span>
              ) : (
                `Lần cuối ${since === 0 ? 'hôm nay' : `${since} ngày trước`}`
              )
            }
            onClick={() => setScreen('backup')}
          />
          <SettingsRow
            icon={RotateCcw}
            color="#95a5a6"
            title={TITLES.reset}
            subtitle="Xoá dữ liệu nhập thử"
            onClick={() => setScreen('reset')}
          />
        </ul>
      </section>
      <section>
        <h2>Trợ giúp</h2>
        <ul className="settings-list">
          <SettingsRow
            icon={BookOpen}
            color="#27ae60"
            title={TITLES.guide}
            subtitle="Ghi giao dịch, budget tuần, thẻ, vay nợ, đồng bộ…"
            onClick={() => setScreen('guide')}
          />
        </ul>
      </section>
    </>
  );
}
