import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import { call, errorPayload, getApi } from '../api';
import type { AppInfo, DetectResult } from '../../shared/ipc';
import type { AppErrorPayload, TargetPublic } from '../../shared/types';
import { initialRunState, runReducer, type RunAction, type RunState } from './run';

export type Screen = 'publish' | 'sites' | 'targets' | 'history';

export interface Loadable<T> {
  data: T | null;
  loading: boolean;
  error: AppErrorPayload | null;
}

const empty = <T,>(): Loadable<T> => ({ data: null, loading: false, error: null });

interface Store {
  screen: Screen;
  setScreen: (s: Screen) => void;
  info: Loadable<AppInfo>;
  sites: Loadable<DetectResult>;
  targets: Loadable<TargetPublic[]>;
  refreshSites: () => Promise<void>;
  setSites: (result: DetectResult) => void;
  refreshTargets: () => Promise<void>;
  run: RunState;
  dispatchRun: (action: RunAction) => void;
  /** Target picked on the Publish and History screens, shared so they stay in step. */
  selectedTargetId: string | null;
  setSelectedTargetId: (id: string | null) => void;
  selectedSiteId: string | null;
  setSelectedSiteId: (id: string | null) => void;
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [screen, setScreen] = useState<Screen>('publish');
  const [info, setInfo] = useState<Loadable<AppInfo>>(empty);
  const [sites, setSitesState] = useState<Loadable<DetectResult>>(empty);
  const [targets, setTargets] = useState<Loadable<TargetPublic[]>>(empty);
  const [run, dispatchRun] = useReducer(runReducer, initialRunState);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);

  const refreshSites = useCallback(async () => {
    setSitesState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await call(getApi().detectSites());
      setSitesState({ data, loading: false, error: null });
    } catch (e) {
      setSitesState((s) => ({ ...s, loading: false, error: errorPayload(e) }));
    }
  }, []);

  const setSites = useCallback((data: DetectResult) => setSitesState({ data, loading: false, error: null }), []);

  const refreshTargets = useCallback(async () => {
    setTargets((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await call(getApi().listTargets());
      setTargets({ data, loading: false, error: null });
    } catch (e) {
      setTargets((s) => ({ ...s, loading: false, error: errorPayload(e) }));
    }
  }, []);

  useEffect(() => {
    void (async () => {
      setInfo({ data: null, loading: true, error: null });
      try {
        setInfo({ data: await call(getApi().appInfo()), loading: false, error: null });
      } catch (e) {
        setInfo({ data: null, loading: false, error: errorPayload(e) });
      }
    })();
    void refreshTargets();
    void refreshSites();
  }, [refreshSites, refreshTargets]);

  useEffect(() => {
    try {
      return getApi().onRunMessage((message) => dispatchRun({ type: 'message', message }));
    } catch {
      return undefined;
    }
  }, []);

  // Keep the selections valid as lists change.
  useEffect(() => {
    const list = targets.data ?? [];
    if (selectedTargetId && !list.some((t) => t.id === selectedTargetId)) setSelectedTargetId(null);
    if (!selectedTargetId && list.length === 1) setSelectedTargetId(list[0]!.id);
  }, [targets.data, selectedTargetId]);
  useEffect(() => {
    const list = sites.data?.sites ?? [];
    if (selectedSiteId && !list.some((s) => s.id === selectedSiteId)) setSelectedSiteId(null);
    if (!selectedSiteId && list.length === 1) setSelectedSiteId(list[0]!.id);
  }, [sites.data, selectedSiteId]);

  const value = useMemo<Store>(
    () => ({
      screen,
      setScreen,
      info,
      sites,
      targets,
      refreshSites,
      setSites,
      refreshTargets,
      run,
      dispatchRun,
      selectedTargetId,
      setSelectedTargetId,
      selectedSiteId,
      setSelectedSiteId,
    }),
    [screen, info, sites, targets, refreshSites, setSites, refreshTargets, run, selectedTargetId, selectedSiteId],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore must be used inside StoreProvider');
  return s;
}
