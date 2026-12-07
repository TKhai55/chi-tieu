/**
 * Dev-only screens for scripts/guide-shots.mjs: parts of the app that need a signed-in account
 * (data password, recovery code), shown with a stand-in account. Never in the built app.
 */
import { DataPasswordGate, RecoveryCodeDialog } from './components/DataPassword';
import type { Cloud } from './useCloud';

const cloud = (status: string, recoveryCode: string | null = null) =>
  ({
    user: { email: 'ban@example.com', verified: true },
    status,
    error: null,
    conflict: null,
    hasRecovery: true,
    recoveryCode,
    engine: async () => ({}),
    showRecoveryCode: () => {},
  }) as unknown as Cloud;

export default function DevPreview({ name }: { name: string }) {
  return (
    <main className="app">
      {name === 'data-password' && <DataPasswordGate cloud={cloud('setup')} />}
      {name === 'unlock' && <DataPasswordGate cloud={cloud('locked')} />}
      {name === 'recovery' && <RecoveryCodeDialog cloud={cloud('synced', 'K7QM-2XPA-VN9R-H4TC-WEZ8')} />}
    </main>
  );
}
