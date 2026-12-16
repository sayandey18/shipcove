import { useEffect } from 'react';
import { ArrowUp, Check, CircleAlert, Clock, Folder, Moon, Rocket, Server, Sun, X, type LucideIcon } from 'lucide-react';
import { EngineBanner } from './components/EngineBanner';
import { EngineStatusPill } from './components/EngineStatusPill';
import { useStore, type Screen } from './state/store';
import { useTheme } from './theme';
import { HistoryScreen } from './screens/HistoryScreen';
import { PublishScreen } from './screens/PublishScreen';
import { SitesScreen } from './screens/SitesScreen';
import { TargetsScreen } from './screens/TargetsScreen';

const NAV: Array<{ id: Screen; label: string; icon: LucideIcon }> = [
  { id: 'publish', label: 'Publish', icon: Rocket },
  { id: 'sites', label: 'Studio sites', icon: Folder },
  { id: 'targets', label: 'Plesk targets', icon: Server },
  { id: 'history', label: 'History', icon: Clock },
];

export function App() {
  const { screen, setScreen, info, historyDot } = useStore();
  const [theme, setTheme] = useTheme();
  const isMac = info.data?.platform === 'darwin';

  return (
    <div className="flex h-screen flex-col bg-canvas text-ink">
      <TitleBar isMac={isMac} />
      <div className="flex min-h-0 flex-1">
        <nav className="flex w-60 shrink-0 flex-col border-r border-line bg-surface px-4 pt-6 pb-5" aria-label="Main">
          <div className="flex items-center gap-2.5 px-2">
            <Logo size={32} />
            <div>
              <p className="text-[15px] leading-5 font-semibold text-ink">WPShip</p>
              <p className="text-caption font-medium text-ink-2">Studio → Plesk</p>
            </div>
          </div>
          <ul className="mt-7 flex-1 space-y-1">
            {NAV.map((item) => {
              const active = screen === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setScreen(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex h-10 w-full items-center gap-2.5 rounded-lg pr-3 pl-3 text-body transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                      active ? 'bg-primary-tint font-semibold text-primary-ink' : 'font-medium text-ink-2 hover:bg-surface-2 hover:text-ink'
                    }`}
                  >
                    {active && <span className="absolute top-1/2 left-0 h-6 w-[3px] -translate-y-1/2 rounded-r-sm bg-primary" aria-hidden="true" />}
                    <item.icon size={20} strokeWidth={1.75} aria-hidden="true" />
                    {item.label}
                    {item.id === 'history' && historyDot && !active && (
                      <span className="ml-auto h-1.5 w-1.5 animate-halo rounded-full bg-primary" aria-hidden="true" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="space-y-4 border-t border-line px-2 pt-4">
            <EngineStatusPill />
            <div className="flex items-center justify-between">
              <p className="text-caption text-ink-2">{info.data ? `Version ${info.data.version}` : ' '}</p>
              <div className="flex h-[26px] items-center gap-0.5 rounded-full bg-surface-2 p-0.5" role="group" aria-label="Theme">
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
                      theme === t ? 'bg-surface text-primary shadow-sm dark:bg-primary-tint' : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    <Icon size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </nav>
        <main className="min-w-0 flex-1 overflow-y-auto" id="main">
          <div className="mx-auto max-w-[944px] px-8 pt-8 pb-10">
            <EngineBanner />
            {screen === 'publish' && <PublishScreen />}
            {screen === 'sites' && <SitesScreen />}
            {screen === 'targets' && <TargetsScreen />}
            {screen === 'history' && <HistoryScreen />}
          </div>
        </main>
      </div>
      <ToastView />
    </div>
  );
}

export function Logo({ size }: { size: number }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center bg-primary text-on-primary ${size >= 24 ? 'rounded-lg' : 'rounded-[4px]'}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <ArrowUp size={Math.round(size * 0.6)} strokeWidth={2.25} />
    </span>
  );
}

/** The 40px strip the window's own title bar would be. Windows and Linux draw their buttons over its right end. */
function TitleBar({ isMac }: { isMac: boolean }) {
  return (
    <header className={`app-drag flex h-10 shrink-0 items-center gap-2 border-b border-line bg-surface ${isMac ? 'justify-center' : 'pl-3'}`}>
      <Logo size={16} />
      <span className="text-caption font-medium text-ink">WPShip</span>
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
      className={`fixed right-8 bottom-6 z-40 flex min-w-[216px] animate-toast items-center gap-3 rounded-xl border bg-surface py-2.5 pr-2 pl-3 shadow-pop ${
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
