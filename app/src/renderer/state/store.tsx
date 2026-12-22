import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { call, errorPayload, getApi } from '../api';
import { hostOf } from '../format';
import type { AppInfo, DetectResult, SettingsView } from '../../shared/ipc';
import { DEFAULT_PREFERENCES, type Preferences } from '../../shared/preferences';
import type { AppErrorPayload, TargetPublic } from '../../shared/types';
import type { UpdateState } from '../../shared/updates';
import { cachedThemePreference, cacheThemePreference, legacyThemeChoice, useAppliedTheme, type Theme } from '../theme';
import { canChooseSite, initialRunState, runReducer, type RunAction, type RunState } from './run';

export type Screen = 'publish' | 'sites' | 'targets' | 'history' | 'settings';

/** The tabs of the Settings screen. */
export type SettingsTab = 'general' | 'updates' | 'about';

/** Opens the target form when the Targets screen mounts (from Publish or a failed run). */
export type TargetsIntent = { kind: 'add' } | { kind: 'edit'; id: string };

export interface Toast {
  id: number;
  tone: 'good' | 'bad' | 'info';
  text: string;
  /** One button on the toast, such as "View". */
  action?: { label: string; onClick: () => void };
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
  showToast: (tone: Toast['tone'], text: string, action?: Toast['action']) => void;
  settingsTab: SettingsTab;
  setSettingsTab: (tab: SettingsTab) => void;
  /** Opens Settings on a tab. */
  openSettings: (tab: SettingsTab) => void;
  settings: Loadable<SettingsView>;
  /** The saved preferences, or the defaults while they load. */
  preferences: Preferences;
  /** Saves a change; shows it at once and puts it back if saving fails. */
  setPreference: (change: Partial<Preferences>) => Promise<void>;
  /** The light or dark theme in use now (System resolved). */
  theme: Theme;
  /** App update state from the main process; null until it arrives. */
  update: UpdateState | null;
  setUpdate: (state: UpdateState) => void;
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
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [settings, setSettings] = useState<Loadable<SettingsView>>(empty);
  const [update, setUpdate] = useState<UpdateState | null>(null);

  const setScreen = useCallback((s: Screen) => {
    setScreenState(s);
    if (s === 'history') setHistoryDot(false);
  }, []);
  const openTargetForm = useCallback((intent: TargetsIntent) => {
    setTargetsIntent(intent);
    setScreenState('targets');
  }, []);
  const clearTargetsIntent = useCallback(() => setTargetsIntent(null), []);
  const showToast = useCallback(
    (tone: Toast['tone'], text: string, action?: Toast['action']) => setToast({ id: Date.now(), tone, text, ...(action ? { action } : {}) }),
    [],
  );
  const openSettings = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setScreenState('settings');
  }, []);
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

  const preferences = useMemo<Preferences>(
    () => settings.data?.preferences ?? { ...DEFAULT_PREFERENCES, theme: cachedThemePreference() },
    [settings.data],
  );
  const theme = useAppliedTheme(preferences.theme);
  useEffect(() => cacheThemePreference(preferences.theme), [preferences.theme]);

  const setPreference = useCallback(
    async (change: Partial<Preferences>) => {
      const before = settings.data;
      if (before) setSettings({ data: { ...before, preferences: { ...before.preferences, ...change } }, loading: false, error: null });
      try {
        const data = await call(getApi().setPreferences(change));
        setSettings({ data, loading: false, error: null });
      } catch (e) {
        if (before) setSettings({ data: before, loading: false, error: null });
        showToast('bad', errorPayload(e).message);
      }
    },
    [settings.data, showToast],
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
    void (async () => {
      try {
        let data = await call(getApi().getSettings());
        // Carry over the light/dark choice made before the Settings screen existed.
        const legacy = legacyThemeChoice();
        if (!data.preferencesSaved && legacy) data = await call(getApi().setPreferences({ theme: legacy }));
        setSettings({ data, loading: false, error: null });
      } catch (e) {
        setSettings({ data: null, loading: false, error: errorPayload(e) });
      }
    })();
    void (async () => {
      try {
        setUpdate(await call(getApi().updateState()));
      } catch {
        // No updater over the bridge (an old preload in tests); Settings › Updates says so.
      }
    })();
  }, [refreshSites, refreshTargets]);

  useEffect(() => {
    try {
      return getApi().onUpdateState(setUpdate);
    } catch {
      return undefined;
    }
  }, []);

  // When an automatic check finds a new version, say so once, wherever the user is.
  const previousUpdateKind = useRef<string | null>(null);
  const updateKind = update?.status.kind ?? null;
  const foundVersion = update?.status.kind === 'available' ? update.status.release.version : null;
  useEffect(() => {
    const was = previousUpdateKind.current;
    previousUpdateKind.current = updateKind;
    if (updateKind !== 'available' || was !== 'checking' || !foundVersion) return;
    if (screen === 'settings' && settingsTab === 'updates') return;
    showToast('info', `Shipcove ${foundVersion} is available`, { label: 'View', onClick: () => openSettings('updates') });
    // Only when the status changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateKind, foundVersion]);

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
    else if (finishedRun.info.kind === 'pull') showToast('good', `${finishedRun.sourceLabel ?? 'The Studio site'} now has the content of ${hostOf(finishedRun.targetLabel)}`);
    else showToast('good', `${hostOf(finishedRun.targetLabel)} was rolled back`);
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

  // Reopen on the site and target host chosen last, when that preference is on.
  const restored = useRef({ site: false, target: false });
  const remember = settings.data?.preferences.rememberLastSelection ?? false;
  const last = settings.data?.lastSelection;
  useEffect(() => {
    if (!settings.data) return;
    if (!restored.current.site && sites.data) {
      restored.current.site = true;
      if (remember && last?.siteId && !selectedSiteId && sites.data.sites.some((x) => x.id === last.siteId)) setSelectedSiteIdRaw(last.siteId);
    }
    if (!restored.current.target && targets.data) {
      restored.current.target = true;
      if (remember && last?.targetId && !selectedTargetId && targets.data.some((x) => x.id === last.targetId)) setSelectedTargetId(last.targetId);
    }
  }, [settings.data, sites.data, targets.data, remember, last, selectedSiteId, selectedTargetId]);
  useEffect(() => {
    if (!remember || !restored.current.site || !restored.current.target) return;
    // Nothing chosen yet (for example just before the remembered choice is restored): keep what's saved.
    if (!selectedSiteId && !selectedTargetId) return;
    void getApi()
      .rememberSelection({ ...(selectedSiteId ? { siteId: selectedSiteId } : {}), ...(selectedTargetId ? { targetId: selectedTargetId } : {}) })
      .catch(() => undefined);
  }, [remember, selectedSiteId, selectedTargetId, sites.data, targets.data]);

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
      settingsTab,
      setSettingsTab,
      openSettings,
      settings,
      preferences,
      setPreference,
      theme,
      update,
      setUpdate,
    }),
    [
      settingsTab,
      openSettings,
      settings,
      preferences,
      setPreference,
      theme,
      update,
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

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore must be used inside StoreProvider');
  return s;
}
