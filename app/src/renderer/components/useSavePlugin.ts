import { useState } from 'react';
import { call, errorPayload, getApi } from '../api';
import { useStore } from '../state/store';
import type { AppErrorPayload } from '../../shared/types';

/** Saves the bundled receiver plugin ZIP where the user picks, and remembers that it did. */
export function useSavePlugin() {
  const { setPluginSavedTo } = useStore();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<AppErrorPayload | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const path = await call(getApi().saveReceiverPlugin());
      if (path) {
        setSaved(path);
        setPluginSavedTo(path);
      }
    } catch (e) {
      setError(errorPayload(e));
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, saved, error };
}
