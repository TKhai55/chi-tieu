/**
 * Random id. crypto.randomUUID only exists in secure contexts, and the app is
 * opened over plain http on the LAN during development, so fall back.
 */
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
