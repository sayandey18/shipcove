import { useEffect } from 'react';
import { Check, CircleAlert, Moon, Plus, Server, Sun, X } from 'lucide-react';
import { call, errorPayload, getApi } from './api';
import { EngineBanner } from './components/EngineBanner';
import { EngineStatusPill } from './components/EngineStatusPill';
import { useStore, type Screen } from './state/store';
import { siteLockReason } from './state/run';
import { useTheme } from './theme';
import { HistoryScreen } from './screens/HistoryScreen';
import { PublishScreen } from './screens/PublishScreen';
import { SitesScreen } from './screens/SitesScreen';
import { SiteAvatar } from './components/SiteAvatar';
import { TargetsScreen } from './screens/TargetsScreen';
import type { StudioSite } from '../shared/types';
import logoUrl from './assets/shipcove-logo.svg';

/** The tabs across the top of the content frame. Their names are what the smoke and e2e tests click. */
const TABS: Array<{ id: Screen; label: string }> = [
  { id: 'publish', label: 'Publish' },
  { id: 'history', label: 'History' },
  { id: 'sites', label: 'Studio sites' },
];

export function App() {
  const { screen, setScreen, info } = useStore();
  const isMac = info.data?.platform === 'darwin';

  return (
    <div className="flex h-screen flex-col bg-chrome text-ink">
      <TitleBar isMac={isMac} />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <div className="mr-2 mb-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-surface">
          <FrameHeader screen={screen} setScreen={setScreen} />
          <main className="min-h-0 flex-1 overflow-y-auto" id="main">
            <div className="max-w-[1080px] px-7 pt-6 pb-10">
              <EngineBanner />
              {screen === 'publish' && <PublishScreen />}
              {screen === 'sites' && <SitesScreen />}
              {screen === 'targets' && <TargetsScreen />}
              {screen === 'history' && <HistoryScreen />}
            </div>
          </main>
        </div>
      </div>
      <ToastView />
    </div>
  );
}

/* ------------------------------------------------------------------ sidebar */

/** The dark column on the left: the brand, the Studio sites to pick from, target hosts and the app's status. */
function Sidebar() {
  const { screen, setScreen, info, sites, targets, selectedSiteId, setSelectedSiteId, setSites, showToast, run } = useStore();
  const [theme, setTheme] = useTheme();
  const list = sites.data?.sites ?? [];
  const runningSiteId = run.current && !run.current.outcome && run.current.info.kind === 'deploy' ? run.current.info.siteId : undefined;
  // While a publish or rollback runs, the other sites can't be chosen.
  const lockReason = siteLockReason(run.current);
  const targetCount = targets.data?.length ?? 0;

  const addFolder = async () => {
    try {
      const picked = await call(getApi().pickSiteFolder());
      if (!picked) return;
      const result = await call(getApi().addSitePath(picked));
      setSites(result);
      const added = result.sites.find((s) => s.path === picked);
      if (added) setSelectedSiteId(added.id);
      setScreen('publish');
    } catch (e) {
      showToast('bad', errorPayload(e).message);
    }
  };

  return (
    <nav className="flex w-60 shrink-0 flex-col bg-chrome px-3 pt-4 pb-3 text-chrome-ink" aria-label="Main">
      <div className="flex items-center gap-2.5 px-2">
        <Logo size={32} />
        <div>
          <p className="text-[15px] leading-5 font-semibold">Shipcove</p>
          <p className="text-caption font-medium text-chrome-ink-2">Studio → Live site</p>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-between pr-1 pl-2">
        <h2 className="text-small font-medium text-chrome-ink-2">Studio sites</h2>
        <button
          type="button"
          aria-label="Add a site folder"
          title="Add a site folder"
          onClick={() => void addFolder()}
          className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-ink-2 hover:bg-chrome-2 hover:text-chrome-ink focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      <ul className="mt-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto" aria-label="Studio sites">
        {sites.loading && !sites.data && <li className="px-2 py-2 text-small text-chrome-ink-2">Looking for sites…</li>}
        {sites.data && list.length === 0 && <li className="px-2 py-2 text-small text-chrome-ink-2">No Studio sites yet</li>}
        {list.map((site) => (
          <li key={site.id}>
            <SiteButton
              site={site}
              active={site.id === selectedSiteId && (screen === 'publish' || screen === 'history')}
              running={site.id === runningSiteId}
              locked={!!lockReason && site.id !== selectedSiteId ? lockReason : undefined}
              onClick={() => {
                setSelectedSiteId(site.id);
                if (screen !== 'publish' && screen !== 'history') setScreen('publish');
              }}
            />
          </li>
        ))}
      </ul>
      {lockReason && list.length > 1 && <p className="mt-2 px-2 text-caption text-chrome-ink-2">{lockReason}.</p>}

      <div className="mt-3 border-t border-chrome-line pt-3">
        <button
          type="button"
          aria-label="Target hosts"
          aria-current={screen === 'targets' ? 'page' : undefined}
          onClick={() => setScreen('targets')}
          className={`flex h-10 w-full items-center gap-2.5 rounded-md px-2 text-body transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
            screen === 'targets' ? 'bg-chrome-2 font-semibold text-chrome-ink' : 'font-medium text-chrome-ink-2 hover:bg-chrome-2 hover:text-chrome-ink'
          }`}
        >
          <Server size={18} strokeWidth={1.75} aria-hidden="true" />
          <span aria-hidden="true">Target hosts</span>
          {targetCount > 0 && (
            <span className="ml-auto text-caption text-chrome-ink-2" aria-hidden="true">
              {targetCount}
            </span>
          )}
        </button>
      </div>

      <div className="mt-3 space-y-3 border-t border-chrome-line px-2 pt-3">
        <div className="[&_.text-ink-2]:text-chrome-ink-2 [&_.text-ink-3]:text-chrome-ink-2">
          <EngineStatusPill />
        </div>
        <div className="flex items-center justify-between">
          <p className="text-caption text-chrome-ink-2">{info.data ? `Version ${info.data.version}` : ' '}</p>
          <div className="flex h-[26px] items-center gap-0.5 rounded-full bg-chrome-2 p-0.5" role="group" aria-label="Theme">
            {(
              [
                ['light', Sun, 'Light theme'],
                ['dark', Moon, 'Dark theme'],
              ] as const
            ).map(([t, Icon, label]) => (
              <button
                key={t}
                type="button"
                aria-label={label}
                aria-pressed={theme === t}
                title={label}
                onClick={() => setTheme(t)}
                className={`flex h-[22px] w-[22px] items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                  theme === t ? 'bg-chrome text-chrome-ink' : 'text-chrome-ink-2 hover:text-chrome-ink'
                }`}
              >
                <Icon size={14} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </nav>
  );
}

function siteSubline(site: StudioSite): string {
  const db = site.database === 'sqlite' ? 'SQLite' : site.database === 'mysql' ? 'MySQL' : 'Database unknown';
  return [db, site.wpVersion && `WordPress ${site.wpVersion}`].filter(Boolean).join(' · ');
}

function SiteButton({
  site,
  active,
  running,
  locked,
  onClick,
}: {
  site: StudioSite;
  active: boolean;
  running: boolean;
  /** Why this site can't be chosen right now, or nothing when it can. */
  locked?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={locked ? undefined : onClick}
      aria-current={active ? 'true' : undefined}
      aria-disabled={locked ? 'true' : undefined}
      title={locked}
      className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
        active ? 'bg-chrome-2' : locked ? 'cursor-not-allowed opacity-50' : 'hover:bg-chrome-2'
      }`}
    >
      <SiteAvatar site={site} size={28} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-body ${active ? 'font-semibold text-chrome-ink' : 'font-medium text-chrome-ink'}`}>{site.name}</span>
        <span className="flex items-center gap-1.5 text-caption text-chrome-ink-2">
          {running ? (
            <>
              <span className="h-1.5 w-1.5 shrink-0 animate-halo rounded-full bg-primary" aria-hidden="true" />
              Publishing…
            </>
          ) : (
            <span className="truncate">{siteSubline(site)}</span>
          )}
        </span>
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ frame header */

/** The top of the content frame: the chosen Studio site and the tabs. */
function FrameHeader({ screen, setScreen }: { screen: Screen; setScreen: (s: Screen) => void }) {
  const { sites, selectedSiteId, historyDot } = useStore();
  const site = (sites.data?.sites ?? []).find((s) => s.id === selectedSiteId) ?? null;
  const noSites = !!sites.data && sites.data.sites.length === 0;
  const versions = site ? [site.wpVersion && `WordPress ${site.wpVersion}`, site.phpVersion && `PHP ${site.phpVersion}`].filter(Boolean).join(' · ') : '';

  return (
    <div className="shrink-0 border-b border-line px-7 pt-5">
      <div className="flex min-h-12 items-center gap-3.5">
        {site ? (
          <>
            <SiteAvatar site={site} size={44} />
            <div className="min-w-0">
              <p className="truncate text-h2 font-semibold text-ink">{site.name}</p>
              <p className="flex min-w-0 items-center gap-2 text-caption text-ink-2">
                <span className="truncate font-mono" title={site.path}>
                  {site.path}
                </span>
                {versions && (
                  <span className="shrink-0">
                    <span aria-hidden="true">· </span>
                    {versions}
                  </span>
                )}
              </p>
            </div>
          </>
        ) : (
          <div>
            <p className="text-h2 font-semibold text-ink">{noSites ? 'Get started' : 'Choose a Studio site'}</p>
            <p className="text-caption text-ink-2">{noSites ? 'Add a WordPress Studio site, then publish it to your live site.' : 'Pick one on the left to publish it or see its history.'}</p>
          </div>
        )}
      </div>
      <div className="mt-3 flex gap-1" role="group" aria-label="Sections">
        {TABS.map((tab) => {
          const active = screen === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setScreen(tab.id)}
              className={`relative -mb-px flex h-10 items-center gap-2 px-3 text-body transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${
                active ? 'font-semibold text-ink' : 'font-medium text-ink-2 hover:text-ink'
              }`}
            >
              {tab.label}
              {tab.id === 'history' && historyDot && !active && <span className="h-1.5 w-1.5 animate-halo rounded-full bg-primary" aria-hidden="true" />}
              {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The Shipcove logo (brand/shipcove-logo.svg). It keeps its own colours in both themes. */
export function Logo({ size }: { size: number }) {
  return <img src={logoUrl} width={size} height={size} alt="" draggable={false} className="shrink-0 select-none" />;
}

/** The 40px strip the window's own title bar would be. Windows and Linux draw their buttons over its right end. */
function TitleBar({ isMac }: { isMac: boolean }) {
  return (
    <header className={`app-drag flex h-10 shrink-0 items-center gap-2 bg-chrome ${isMac ? 'justify-center' : 'pl-3'}`}>
      <Logo size={16} />
      <span className="text-caption font-medium text-chrome-ink">Shipcove</span>
    </header>
  );
}

function ToastView() {
  const { toast, dismissToast } = useStore();
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(dismissToast, 6000);
    return () => clearTimeout(t);
  }, [toast, dismissToast]);
  if (!toast) return null;
  const good = toast.tone === 'good';
  return (
    <div
      key={toast.id}
      role="status"
      className={`fixed right-8 bottom-6 z-40 flex min-w-[216px] animate-toast items-center gap-3 rounded-lg border bg-surface py-2.5 pr-2 pl-3 shadow-pop ${
        good ? 'border-success-line' : 'border-danger-line'
      }`}
    >
      <span className={`flex h-6 w-6 items-center justify-center rounded-full ${good ? 'bg-success-tint text-success' : 'bg-danger-tint text-danger'}`}>
        {good ? <Check size={14} aria-hidden="true" /> : <CircleAlert size={14} aria-hidden="true" />}
      </span>
      <span className="flex-1 text-body font-semibold text-ink">{toast.text}</span>
      <button type="button" aria-label="Dismiss" onClick={dismissToast} className="rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-ink">
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
