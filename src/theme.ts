/**
 * Look and feel, per device (like the phone's own dark mode), so it is kept in
 * localStorage rather than in the backed-up app data.
 */
export type ThemeMode = 'system' | 'light' | 'dark';
export type Accent = 'teal' | 'blue' | 'purple' | 'orange' | 'pink';

export interface ThemePrefs {
  mode: ThemeMode;
  accent: Accent;
}

export const ACCENTS: { id: Accent; label: string; colors: [string, string] }[] = [
  { id: 'teal', label: 'Xanh ngọc', colors: ['#0e9f74', '#0b7fbf'] },
  { id: 'blue', label: 'Xanh dương', colors: ['#2563eb', '#0891b2'] },
  { id: 'purple', label: 'Tím', colors: ['#7c3aed', '#db2777'] },
  { id: 'orange', label: 'Cam', colors: ['#ea580c', '#e11d48'] },
  { id: 'pink', label: 'Hồng', colors: ['#db2777', '#9333ea'] },
];

const KEY = 'expense-app:theme';
const DEFAULTS: ThemePrefs = { mode: 'system', accent: 'teal' };

export function loadTheme(): ThemePrefs {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Partial<ThemePrefs>;
    return {
      mode: raw.mode === 'light' || raw.mode === 'dark' ? raw.mode : 'system',
      accent: ACCENTS.some((a) => a.id === raw.accent) ? (raw.accent as Accent) : 'teal',
    };
  } catch {
    return DEFAULTS;
  }
}

export function saveTheme(prefs: ThemePrefs): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Without storage the choice lasts until the app is closed.
  }
  applyTheme(prefs);
}

/** Sets data-theme / data-accent on <html> (read by styles.css) and the browser bar colour. */
export function applyTheme(prefs: ThemePrefs): void {
  const root = document.documentElement;
  if (prefs.mode === 'system') delete root.dataset.theme;
  else root.dataset.theme = prefs.mode;
  if (prefs.accent === 'teal') delete root.dataset.accent;
  else root.dataset.accent = prefs.accent;

  const dark =
    prefs.mode === 'dark' ||
    (prefs.mode === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    if (prefs.mode === 'system') {
      meta.content = meta.media.includes('dark') ? '#0f1318' : '#eef1f6';
    } else {
      meta.content = dark ? '#0f1318' : '#eef1f6';
    }
  }
}
