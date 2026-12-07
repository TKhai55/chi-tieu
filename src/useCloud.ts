import { useCallback, useEffect, useRef, useState } from 'react';
import type { CloudEngine, CloudUser, Conflict, SyncStatus } from './cloud';
import { CLOUD_AUTH_KEY, CLOUD_REDIRECT_KEY, cloudEnabled } from './firebaseConfig';
import type { AppData } from './types';

export type { CloudUser, Conflict, SyncStatus };

export interface CloudState {
  user: CloudUser | null;
  status: SyncStatus;
  error: string | null;
  conflict: Conflict | null;
  /** The account has a recovery code for its data password (false: suggest making one). */
  hasRecovery: boolean;
  /** A recovery code just made, to show once. */
  recoveryCode: string | null;
}

/** Signed in before (or coming back from Google): load Firebase right away. */
function shouldLoadAtStart(): boolean {
  if (!cloudEnabled) return false;
  try {
    return (
      window.localStorage.getItem(CLOUD_AUTH_KEY) === '1' || window.sessionStorage.getItem(CLOUD_REDIRECT_KEY) === '1'
    );
  } catch {
    return false;
  }
}

/**
 * Account and sync state. Firebase is loaded only when needed; until then (and when signed
 * out) the app works from this device alone.
 */
export function useCloud(data: AppData, setData: (data: AppData) => void, loaded: AppData) {
  const [state, setState] = useState<CloudState>({
    user: null,
    status: 'idle',
    error: null,
    conflict: null,
    hasRecovery: true,
    recoveryCode: null,
  });
  const engineRef = useRef<Promise<CloudEngine> | null>(null);
  const engineReady = useRef<CloudEngine | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const loadedRef = useRef(loaded);
  const setDataRef = useRef(setData);
  setDataRef.current = setData;

  const engine = useCallback((): Promise<CloudEngine> => {
    engineRef.current ??= import('./cloud').then(({ createEngine }) => {
      const created = createEngine({
        getLocal: () => dataRef.current,
        getLoaded: () => loadedRef.current,
        setLocal: (next) => {
          dataRef.current = next;
          setDataRef.current(next);
        },
        onUser: (user) => setState((s) => ({ ...s, user })),
        onStatus: (status, error) =>
          setState((s) => ({
            ...s,
            status,
            error: error ?? null,
            hasRecovery: status === 'synced' ? (engineReady.current?.hasRecoveryCode() ?? true) : s.hasRecovery,
          })),
        onConflict: (conflict) => setState((s) => ({ ...s, conflict })),
      });
      engineReady.current = created;
      return created;
    });
    return engineRef.current;
  }, []);

  useEffect(() => {
    if (shouldLoadAtStart()) void engine();
  }, [engine]);

  // Every change on this device goes up (a no-op when it came from the cloud).
  useEffect(() => {
    engineReady.current?.push(data);
  }, [data]);

  /** Shows a new recovery code once (it is not stored anywhere readable). */
  const showRecoveryCode = useCallback((code: string | null) => {
    setState((s) => ({ ...s, recoveryCode: code, hasRecovery: code ? true : s.hasRecovery }));
  }, []);

  return { ...state, engine, showRecoveryCode };
}

export type Cloud = ReturnType<typeof useCloud>;
