// Cloudflare Pages Function: serves Firebase's sign-in pages (/__/auth/*, /__/firebase/*) from
// the app's own domain. Safari blocks the sign-in flow when it runs on another site
// (*.firebaseapp.com), which breaks Google sign-in in the home-screen app.
// public/_routes.json limits this function to /__/* so the rest of the site stays static.
// Change to your project's https://<project-id>.firebaseapp.com for your own copy.
const FIREBASE_HOST = 'https://chi-tieu-25061.firebaseapp.com';

export async function onRequest({ request }) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/__/')) return new Response('Not found', { status: 404 });
  const target = new URL(url.pathname + url.search, FIREBASE_HOST);
  // Pass redirects (to Google's account chooser) back to the browser instead of following them.
  return fetch(new Request(target, request), { redirect: 'manual' });
}
