import { EngineStatusPill } from './components/EngineStatusPill';
import { isRunActive } from './state/run';
import { useStore, type Screen } from './state/store';
import { HistoryScreen } from './screens/HistoryScreen';
import { PublishScreen } from './screens/PublishScreen';
import { SitesScreen } from './screens/SitesScreen';
import { TargetsScreen } from './screens/TargetsScreen';

const NAV: Array<{ id: Screen; label: string; icon: string }> = [
  { id: 'publish', label: 'Publish', icon: 'M12 16V4m0 0-5 5m5-5 5 5M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2' },
  { id: 'sites', label: 'Studio sites', icon: 'M4 5h16v10H4zM8 19h8M12 15v4' },
  { id: 'targets', label: 'Plesk targets', icon: 'M5 7h14v4H5zM5 13h14v4H5zM8 9h.01M8 15h.01' },
  { id: 'history', label: 'History', icon: 'M12 8v4l3 2M21 12a9 9 0 1 1-3-6.7M21 4v4h-4' },
];

export function App() {
  const { screen, setScreen, info, run } = useStore();
  const running = isRunActive(run.current);

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900">
      <nav className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-white" aria-label="Main">
        <div className="flex items-center gap-2 px-5 py-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">W</div>
          <div>
            <p className="text-sm font-semibold leading-tight">WPShip</p>
            <p className="text-xs text-slate-500">Studio → Plesk</p>
          </div>
        </div>
        <ul className="flex-1 space-y-1 px-3">
          {NAV.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => setScreen(item.id)}
                aria-current={screen === item.id ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium ${
                  screen === item.id ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d={item.icon} strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {item.label}
                {item.id === 'publish' && running && <span className="ml-auto h-2 w-2 animate-pulse rounded-full bg-blue-600" aria-label="running" />}
              </button>
            </li>
          ))}
        </ul>
        <div className="space-y-2 border-t border-slate-100 px-5 py-4 text-xs text-slate-500">
          <EngineStatusPill />
          {info.data && <p>Version {info.data.version}</p>}
        </div>
      </nav>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-8 py-8">
          {screen === 'publish' && <PublishScreen />}
          {screen === 'sites' && <SitesScreen />}
          {screen === 'targets' && <TargetsScreen />}
          {screen === 'history' && <HistoryScreen />}
        </div>
      </main>
    </div>
  );
}
