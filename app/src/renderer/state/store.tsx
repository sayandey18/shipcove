import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import { call, errorPayload, getApi } from '../api';
import type { AppInfo, DetectResult } from '../../shared/ipc';
import type { AppErrorPayload, TargetPublic } from '../../shared/types';
import { canChooseSite, initialRunState, runReducer, type RunAction, type RunState } from './run';

export type Screen = 'publish' | 'sites' | 'targets' | 'history';

/** Opens the target form when the Targets screen mounts (from Publish or a failed run). */
export type TargetsIntent = { kind: 'add' } | { kind: 'edit'; id: string };

export interface Toast {
  id: number;
  tone: 'good' | 'bad';
  text: string;
}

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
  /** A dot on the History nav item: a run has happened that History will show. */
  historyDot: boolean;
  targetsIntent: TargetsIntent | null;
  /** Switch to Targets and open the add or edit form there. */
  openTargetForm: (intent: TargetsIntent) => void;
  clearTargetsIntent: () => void;
  toast: Toast | null;
  showToast: (tone: Toast['tone'], text: string) => void;
  dismissToast: () => void;
  /** Where the receiver plugin ZIP was saved this session, for the setup checklist. */
  pluginSavedTo: string | null;
  setPluginSavedTo: (path: string) => void;
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [screen, setScreenState] = useState<Screen>('publish');
  const [historyDot, setHistoryDot] = useState(false);
  const [targetsIntent, setTargetsIntent] = useState<TargetsIntent | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [pluginSavedTo, setPluginSavedTo] = useState<string | null>(null);

  const setScreen = useCallback((s: Screen) => {
    setScreenState(s);
    if (s === 'history') setHistoryDot(false);
  }, []);
  const openTargetForm = useCallback((intent: TargetsIntent) => {
    setTargetsIntent(intent);
    setScreenState('targets');
  }, []);
  const clearTargetsIntent = useCallback(() => setTargetsIntent(null), []);
  const showToast = useCallback((tone: Toast['tone'], text: string) => setToast({ id: Date.now(), tone, text }), []);
  const dismissToast = useCallback(() => setToast(null), []);
  const [info, setInfo] = useState<Loadable<AppInfo>>(empty);
  const [sites, setSitesState] = useState<Loadable<DetectResult>>(empty);
  const [targets, setTargets] = useState<Loadable<TargetPublic[]>>(empty);
  const [run, dispatchRunRaw] = useReducer(runReducer, initialRunState);
  const dispatchRun = useCallback((action: RunAction) => {
    if (action.type === 'started') setHistoryDot(true);
    dispatchRunRaw(action);
  }, []);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [selectedSiteId, setSelectedSiteIdRaw] = useState<string | null>(null);
  // The chosen site cannot change while a publish or rollback is running.
  const runNow = run.current;
  const setSelectedSiteId = useCallback(
    (id: string | null) => setSelectedSiteIdRaw((prev) => (canChooseSite(runNow, prev, id) ? id : prev)),
    [runNow],
  );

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
      return getApi().onRunMessage((message) => dispatchRunRaw({ type: 'message', message }));
    } catch {
      return undefined;
    }
  }, []);

  // Say so when a run finishes well, wherever the user is in the app.
  const outcome = run.current?.outcome;
  const finishedRun = run.current;
  useEffect(() => {
    if (!outcome || outcome.status !== 'succeeded' || !finishedRun) return;
    if (finishedRun.info.kind === 'deploy') showToast('good', `${finishedRun.sourceLabel ?? 'Your site'} is live`);
    else showToast('good', `${hostLabel(finishedRun.targetLabel)} was rolled back`);
    // Only when the outcome first arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outcome]);

  // Keep the selections valid as lists change.
  useEffect(() => {
    const list = targets.data ?? [];
    if (selectedTargetId && !list.some((t) => t.id === selectedTargetId)) setSelectedTargetId(null);
    if (!selectedTargetId && list.length === 1) setSelectedTargetId(list[0]!.id);
  }, [targets.data, selectedTargetId]);
  useEffect(() => {
    const list = sites.data?.sites ?? [];
    if (selectedSiteId && !list.some((s) => s.id === selectedSiteId)) setSelectedSiteIdRaw(null);
    if (!selectedSiteId && list.length === 1) setSelectedSiteIdRaw(list[0]!.id);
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
      historyDot,
      targetsIntent,
      openTargetForm,
      clearTargetsIntent,
      toast,
      showToast,
      dismissToast,
      pluginSavedTo,
      setPluginSavedTo,
    }),
    [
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
      selectedSiteId,
      setSelectedSiteId,
      historyDot,
      targetsIntent,
      openTargetForm,
      clearTargetsIntent,
      toast,
      showToast,
      dismissToast,
      pluginSavedTo,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

function hostLabel(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore must be used inside StoreProvider');
  return s;
}
