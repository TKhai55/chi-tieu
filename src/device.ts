/** Opened as an installed app (from the home screen), not in a browser tab. */
export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIOS(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent);
}

/**
 * iPhone Safari keeps its own storage, apart from the home-screen app: whatever is entered in
 * the browser does not show up once the app is added to the home screen.
 */
export function inIOSBrowser(): boolean {
  return isIOS() && !isStandalone();
}
