import { PUSH_URL } from './firebaseConfig';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { DialogProvider } from './components/Dialogs';
import './styles.css';
import { applyTheme, loadTheme } from './theme';

// Before the first render, so the page never flashes the wrong colours.
applyTheme(loadTheme());

const root = createRoot(document.getElementById('root')!);
const preview = import.meta.env.DEV ? new URLSearchParams(window.location.search).get('preview') : null;
if (import.meta.env.DEV && preview) {
  // Screens for the guide pictures (scripts/guide-shots.mjs); removed from production builds.
  void import('./devPreview').then(({ default: DevPreview }) =>
    root.render(
      <DialogProvider>
        <DevPreview name={preview} />
      </DialogProvider>,
    ),
  );
} else {
  root.render(
    <StrictMode>
      <DialogProvider>
        <App />
      </DialogProvider>
    </StrictMode>,
  );
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // The worker learns the reminder server's address from its own URL (public/sw.js).
    navigator.serviceWorker.register(`/sw.js?push=${encodeURIComponent(PUSH_URL)}`).catch((error) => {
      console.error('Service worker registration failed', error);
    });
  });
}

// Ask the browser not to evict our localStorage under storage pressure (best effort).
void navigator.storage?.persist?.().catch(() => false);
