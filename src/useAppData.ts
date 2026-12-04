import { useEffect, useState } from 'react';
import { todayISO } from './dates';
import { loadData, saveData, type LoadResult } from './storage';
import type { AppData } from './types';

/** Remembers when tracking began: the earliest record, or today for a fresh start. */
function withTrackingStart(result: LoadResult): LoadResult {
  if (result.data.settings.trackingStart) return result;
  const earliest = result.data.transactions.reduce(
    (min, t) => (t.date < min ? t.date : min),
    todayISO(),
  );
  return {
    ...result,
    data: { ...result.data, settings: { ...result.data.settings, trackingStart: earliest } },
  };
}

function initialLoad(): LoadResult {
  try {
    return withTrackingStart(loadData(window.localStorage));
  } catch (error) {
    console.error('Cannot read localStorage', error);
    return withTrackingStart(loadData({ getItem: () => null, setItem: () => {} }));
  }
}

/** App data kept in React state and written to localStorage on every change. */
export function useAppData() {
  const [initial] = useState(initialLoad);
  const [data, setData] = useState<AppData>(initial.data);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    try {
      saveData(window.localStorage, data);
      setSaveError(null);
    } catch (error) {
      console.error('Cannot write localStorage', error);
      setSaveError('Không lưu được dữ liệu vào máy. Dữ liệu mới có thể mất khi đóng app.');
    }
  }, [data]);

  return { data, setData, saveError, corruptBackupKey: initial.corruptBackupKey, loaded: initial.data };
}
