// ===== Deployment settings: change everything in this file for your own copy (see README). =====
// All values are public by design (they ship in every web page). Access is controlled by the
// Firestore rules, the authorized domains of Firebase Auth, App Check, and end-to-end encryption.
// Leave apiKey empty to run without accounts / sync (data stays on each device).

/** Firebase web app settings (Firebase console → Project settings → Your apps). */
export const firebaseConfig = {
  apiKey: 'AIzaSyDDO-ZUC3ouEj-QNwJ0OlUZKKEpmdNao7w',
  authDomain: 'chi-tieu-25061.firebaseapp.com',
  projectId: 'chi-tieu-25061',
  storageBucket: 'chi-tieu-25061.firebasestorage.app',
  messagingSenderId: '595937851394',
  appId: '1:595937851394:web:1e92f174f7dfa98b91cf1b',
};

/** The deployed app proxies Firebase's sign-in pages (functions/[[path]].js) so Google sign-in
 * stays on the app's own domain; Safari blocks the cross-site flow in home-screen apps. */
export const PROXIED_HOST = 'expense-app-62o.pages.dev';

/**
 * App Check (reCAPTCHA Enterprise site key, public): proves requests come from this app on its
 * real domain, so the public config above can't be reused by other sites or scripts.
 * Empty = off.
 */
export const APP_CHECK_SITE_KEY = '6LedejwuAAAAALWEOfnCdJsWbANRfcJKZg3J71Do';

/** Reminder notifications (push/worker.js); empty URL = notifications off. */
export const PUSH_URL: string = 'https://chi-tieu-push.thienkhaiak5555.workers.dev';
export const VAPID_PUBLIC_KEY =
  'BD5Mv_jGXTwOJDwMt0rF4dKPCaBngNhpJkI8oRL413sICej5EiClppUoI37PpmjzukhLijyzXzkxNg4FpvjlIHw';

export const cloudEnabled = firebaseConfig.apiKey !== '';
export const pushEnabled = cloudEnabled && PUSH_URL !== '';

/** Local flags (per device, not synced). */
export const CLOUD_UID_KEY = 'expense-app:cloud-uid';
export const CLOUD_AUTH_KEY = 'expense-app:cloud-auth';
export const CLOUD_REDIRECT_KEY = 'expense-app:cloud-redirect';
