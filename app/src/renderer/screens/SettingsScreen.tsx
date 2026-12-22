import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  Bell,
  BookOpen,
  Bug,
  CircleAlert,
  CircleCheck,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  GitBranch,
  History as HistoryIcon,
  Info,
  LoaderCircle,
  Lock,
  Monitor,
  Moon,
  PackageX,
  PanelBottom,
  Power,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldCheck,
  Sun,
  WifiOff,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { copyText } from '../clipboard';
import { Logo } from '../components/Logo';
import { Badge, Button, Callout, Card, CodeChip, ErrorBox, IconTile, Modal, PageHeader, Switch, type Tone } from '../components/ui';
import { formatBytes, formatDateTime, formatRelative } from '../format';
import { isRunActive } from '../state/run';
import { useStore } from '../state/store';
import type { Preferences, ThemePreference } from '../../shared/preferences';
import type { AppErrorPayload } from '../../shared/types';
import { LINKS, type InstallKind, type ReleaseSummary, type UpdateState } from '../../shared/updates';

export function SettingsScreen() {
  const { settingsTab } = useStore();
  // Each tab starts at the top, not where the last one was scrolled to.
  // Braces matter: scrollTo may return a promise, and React would call it as a clean-up.
  useEffect(() => {
    void document.getElementById('main')?.scrollTo({ top: 0 });
  }, [settingsTab]);
  if (settingsTab === 'updates') return <UpdatesTab />;
  if (settingsTab === 'about') return <AboutTab />;
  return <GeneralTab />;
}

function openExternal(url: string) {
  window.open(url, '_blank', 'noopener');
}

/* ------------------------------------------------------------------ shared parts */

function Section({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <Card>
      <div className="border-b border-line px-5 py-4">
        <h2 className="text-h2 font-semibold text-ink">{title}</h2>
        <p className="mt-0.5 text-small text-ink-2">{lead}</p>
      </div>
      <div className="divide-y divide-line">{children}</div>
    </Card>
  );
}

function SettingRow({
  icon,
  label,
  help,
  control,
  children,
}: {
  icon: LucideIcon;
  label: string;
  help: ReactNode;
  control?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3.5 px-5 py-4">
      <IconTile icon={icon} size={32} />
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium text-ink">{label}</p>
        <div className="mt-0.5 text-small text-ink-2">{help}</div>
        {children}
      </div>
      {control && <div className="pt-1">{control}</div>}
    </div>
  );
}

/** A preference switch. Its accessible name is the row's label. */
function PrefSwitch({ name, label, disabled }: { name: keyof Omit<Preferences, 'theme'>; label: string; disabled?: boolean }) {
  const { preferences, setPreference, settings } = useStore();
  return (
    <Switch
      label={label}
      checked={preferences[name]}
      disabled={disabled || !settings.data}
      onChange={(v) => void setPreference({ [name]: v })}
    />
  );
}

/* ------------------------------------------------------------------ General */

const THEMES: Array<{ id: ThemePreference; label: string; icon: LucideIcon }> = [
  { id: 'system', label: 'System', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
];

function GeneralTab() {
  const { settings } = useStore();
  const supports = settings.data?.supports;
  return (
    <div className="space-y-4">
      <PageHeader title="General" description="Choose how Shipcove looks and behaves on this computer. Changes are saved as soon as you make them." />
      {settings.error && <ErrorBox error={settings.error} title="Couldn’t load your settings" />}
      <Section title="Appearance" lead="How Shipcove looks on this computer.">
        <div className="px-5 pt-4 pb-5">
          <p className="text-body font-medium text-ink" id="theme-label">
            Theme
          </p>
          <p className="mt-0.5 text-small text-ink-2">System follows your computer’s light or dark setting and changes with it.</p>
          <ThemePicker />
        </div>
      </Section>
      <Section title="Startup and window" lead="What Shipcove does when you sign in and when you close it.">
        <SettingRow
          icon={Power}
          label="Launch Shipcove when you sign in"
          help={
            supports?.launchAtLogin === false
              ? 'Available in the installed app (Windows installer, .deb or AppImage).'
              : 'Starts Shipcove in the background when you sign in to this computer.'
          }
          control={<PrefSwitch name="launchAtLogin" label="Launch Shipcove when you sign in" disabled={supports?.launchAtLogin === false} />}
        />
        <SettingRow
          icon={PanelBottom}
          label="Minimize to the system tray"
          help="Closing the window keeps Shipcove running in the tray, so a publish can finish. Quit from the tray icon’s menu."
          control={<PrefSwitch name="minimizeToTray" label="Minimize to the system tray" disabled={supports?.tray === false} />}
        >
          <p className="mt-1.5 text-caption text-ink-3">On Linux this needs a desktop that shows tray icons.</p>
        </SettingRow>
        <SettingRow
          icon={Bell}
          label="Tell me when a publish or rollback ends"
          help="Shows a desktop notification when Shipcove isn’t the window in front, for example while it runs in the tray."
          control={<PrefSwitch name="notifyWhenDone" label="Tell me when a publish or rollback ends" />}
        />
      </Section>
      <Section title="Your work" lead="How Shipcove picks up where you left off.">
        <SettingRow
          icon={HistoryIcon}
          label="Remember the last site and target host"
          help="Shipcove opens with the Studio site and target host you used last."
          control={<PrefSwitch name="rememberLastSelection" label="Remember the last site and target host" />}
        />
        <SettingRow
          icon={ShieldCheck}
          label="Ask before removing things"
          help="Asks before you remove a target host or a site folder from Shipcove."
          control={<PrefSwitch name="confirmRemovals" label="Ask before removing things" />}
        >
          <div className="mt-2.5">
            <Callout tone="info">Publishing and rolling back always ask first, because they replace your live site.</Callout>
          </div>
        </SettingRow>
        <SettingRow
          icon={Zap}
          label="Send only the files that changed"
          help="When you publish a site again, Shipcove uploads only the files that changed since its last publish from this computer. The live site copies the rest from itself and checks each one first. If something changed on the live site, Shipcove sends every file instead. Needs Shipcove Receiver 1.3.0 or newer."
          control={<PrefSwitch name="sendChangedFilesOnly" label="Send only the files that changed" />}
        />
      </Section>
    </div>
  );
}

function ThemePicker() {
  const { preferences, setPreference } = useStore();
  const current = preferences.theme;
  const pick = (t: ThemePreference) => void setPreference({ theme: t });
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = THEMES[(index + step + THEMES.length) % THEMES.length]!;
    pick(next.id);
    (e.currentTarget.parentElement?.children[THEMES.indexOf(next)] as HTMLElement | undefined)?.focus();
  };
  return (
    <div role="radiogroup" aria-labelledby="theme-label" className="mt-3 flex flex-wrap gap-3">
      {THEMES.map((t, i) => {
        const on = t.id === current;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => pick(t.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`w-44 overflow-hidden rounded-lg bg-surface text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              on ? 'ring-2 ring-primary' : 'ring-1 ring-line hover:ring-ink-4'
            }`}
          >
            <span className="block h-20 border-b border-line" aria-hidden="true">
              {t.id === 'system' ? (
                <span className="flex h-full">
                  <ThemePreview scope="theme-light" />
                  <ThemePreview scope="dark" />
                </span>
              ) : (
                <ThemePreview scope={t.id === 'dark' ? 'dark' : 'theme-light'} />
              )}
            </span>
            <span className="flex items-center gap-2 px-3 py-2.5 text-body font-medium text-ink">
              <t.icon size={16} aria-hidden="true" />
              {t.label}
              <span
                className={`ml-auto h-4 w-4 rounded-full ${on ? 'border-[5px] border-primary' : 'border-[1.5px] border-ink-4'}`}
                aria-hidden="true"
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A tiny picture of the app in one theme: the dark frame and a content panel. */
function ThemePreview({ scope }: { scope: 'theme-light' | 'dark' }) {
  return (
    <span className={`${scope} flex h-full flex-1 bg-chrome`}>
      <span className="w-[30%]" />
      <span className="my-1.5 mr-1.5 flex flex-1 flex-col gap-1 rounded-sm bg-surface p-1.5">
        <span className="h-1 w-3/5 rounded-full bg-line" />
        <span className="h-1 w-4/5 rounded-full bg-line" />
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ Updates */

function UpdatesTab() {
  const { update, setUpdate, run } = useStore();
  const [actionError, setActionError] = useState<AppErrorPayload | null>(null);
  const [later, setLater] = useState<string | null>(null);
  const [confirmInstall, setConfirmInstall] = useState(false);

  const act = async (fn: () => Promise<UpdateState>) => {
    setActionError(null);
    try {
      setUpdate(await fn());
    } catch (e) {
      setActionError(errorPayload(e));
    }
  };
  const check = () => act(() => call(getApi().checkForUpdates()));
  const download = () => {
    setLater(null);
    return act(() => call(getApi().downloadUpdate()));
  };
  const cancel = () => act(() => call(getApi().cancelUpdateDownload()));
  const install = async () => {
    setActionError(null);
    setConfirmInstall(false);
    try {
      await call(getApi().installUpdate());
    } catch (e) {
      setActionError(errorPayload(e));
    }
  };

  const checking = update?.status.kind === 'checking';
  const busyElsewhere = update?.status.kind === 'downloading' || update?.status.kind === 'downloaded';
  const runBlocks = isRunActive(run.current) || !!update?.installBlocked;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Updates"
        description="Shipcove looks for new versions on GitHub. Nothing downloads or installs until you say so."
        actions={
          <>
            {update?.lastCheckedAt && <span className="text-caption text-ink-3">Last checked {formatRelative(update.lastCheckedAt)}</span>}
            <Button icon={RefreshCw} busy={checking} disabled={!update?.canInstall || busyElsewhere} onClick={() => void check()}>
              {checking ? 'Checking…' : 'Check for updates'}
            </Button>
          </>
        }
      />
      {!update ? (
        <Card className="p-5">
          <p className="text-body text-ink-2">Loading update status…</p>
        </Card>
      ) : (
        <UpdateStatusCard
          update={update}
          runBlocks={runBlocks}
          later={later}
          onLater={(v) => setLater(v)}
          onCheck={() => void check()}
          onDownload={() => void download()}
          onCancel={() => void cancel()}
          onInstall={() => (update.installKind === 'deb' ? setConfirmInstall(true) : void install())}
        />
      )}
      {actionError && <ErrorBox error={actionError} />}
      <UpdateSettings update={update} />
      {confirmInstall && update?.status.kind === 'downloaded' && (
        <InstallDialog release={update.status.release} current={update.currentVersion} onClose={() => setConfirmInstall(false)} onConfirm={() => void install()} />
      )}
    </div>
  );
}

function StatusCard({
  tone,
  icon,
  spin,
  title,
  children,
  actions,
  extra,
}: {
  tone: Tone | 'primary';
  icon: LucideIcon;
  spin?: boolean;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-start gap-3.5" role="status">
        <span className={spin ? '[&_svg]:animate-spin' : ''}>
          <IconTile icon={icon} tone={tone} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-h2 font-semibold text-ink">{title}</h2>
          {children && <div className="mt-0.5 text-small text-ink-2">{children}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {extra}
    </Card>
  );
}

function releaseLine(release: ReleaseSummary, current: string): string {
  return [
    `You have ${current}.`,
    [release.releaseDate && `Released ${formatDateTime(release.releaseDate)}`, release.size ? `${formatBytes(release.size)} download` : null].filter(Boolean).join(' · '),
  ]
    .filter(Boolean)
    .join(' ');
}

function ReleaseNotes({ release }: { release: ReleaseSummary }) {
  return (
    <div className="mt-4 rounded-lg bg-surface-2 p-4">
      <p className="text-caption font-medium tracking-wide text-ink-3 uppercase">What’s new in {release.version}</p>
      {release.notes ? (
        <p className="mt-2 max-h-64 overflow-y-auto text-body whitespace-pre-line text-ink-2">{release.notes}</p>
      ) : (
        <p className="mt-2 text-body text-ink-2">This release has no notes in the app.</p>
      )}
      <Button variant="link" className="mt-3" iconRight={ExternalLink} onClick={() => openExternal(release.url)}>
        Read the full release notes on GitHub
      </Button>
    </div>
  );
}

function UpdateStatusCard({
  update,
  runBlocks,
  later,
  onLater,
  onCheck,
  onDownload,
  onCancel,
  onInstall,
}: {
  update: UpdateState;
  runBlocks: boolean;
  later: string | null;
  onLater: (version: string | null) => void;
  onCheck: () => void;
  onDownload: () => void;
  onCancel: () => void;
  onInstall: () => void;
}) {
  const { setScreen } = useStore();
  const s = update.status;
  if (!update.canInstall)
    return (
      <StatusCard
        tone="warn"
        icon={Info}
        title="Updates can’t be installed from here"
        actions={
          <Button icon={ExternalLink} onClick={() => openExternal(LINKS.releases)}>
            Open download page
          </Button>
        }
      >
        {update.unsupportedReason ?? 'This copy of Shipcove can’t replace itself.'} You can download new versions from GitHub.
      </StatusCard>
    );

  switch (s.kind) {
    case 'idle':
      return (
        <StatusCard tone="neutral" icon={RefreshCw} title={`Shipcove ${update.currentVersion}`}>
          Check for updates to see whether there’s a newer version.
        </StatusCard>
      );
    case 'checking':
      return (
        <StatusCard tone="info" icon={LoaderCircle} spin title="Checking for updates…">
          Looking for a newer version on GitHub.
        </StatusCard>
      );
    case 'up-to-date':
      return (
        <StatusCard tone="good" icon={CircleCheck} title="You’re up to date">
          Shipcove {update.currentVersion} is the newest version. Checked {formatRelative(s.checkedAt)}.
        </StatusCard>
      );
    case 'no-release':
      return (
        <StatusCard
          tone="neutral"
          icon={PackageX}
          title="No updates found"
          actions={
            <Button icon={ExternalLink} onClick={() => openExternal(LINKS.releases)}>
              Open releases page
            </Button>
          }
        >
          GitHub has no Shipcove release with update files for this computer yet. You’re on {update.currentVersion}.
        </StatusCard>
      );
    case 'available':
      if (later === s.release.version)
        return (
          <StatusCard
            tone="primary"
            icon={Download}
            title={`Shipcove ${s.release.version} is available`}
            actions={
              <Button variant="primary" icon={Download} onClick={onDownload}>
                Download update
              </Button>
            }
          >
            You chose to update later. {releaseLine(s.release, update.currentVersion)}
          </StatusCard>
        );
      return (
        <StatusCard
          tone="primary"
          icon={Download}
          title={`Shipcove ${s.release.version} is available`}
          actions={
            <>
              <Button onClick={() => onLater(s.release.version)}>Later</Button>
              <Button variant="primary" icon={Download} onClick={onDownload}>
                Download update
              </Button>
            </>
          }
          extra={<ReleaseNotes release={s.release} />}
        >
          {releaseLine(s.release, update.currentVersion)}
        </StatusCard>
      );
    case 'downloading': {
      const p = s.progress;
      const left = p.bytesPerSecond > 0 && p.total > p.transferred ? Math.ceil((p.total - p.transferred) / p.bytesPerSecond) : null;
      const pct = Math.round(p.percent);
      return (
        <StatusCard
          tone="info"
          icon={Download}
          title={`Downloading Shipcove ${s.release.version}`}
          actions={<Button onClick={onCancel}>Cancel download</Button>}
          extra={
            <div className="mt-4">
              <div className="flex items-baseline gap-3">
                <span className="text-display font-semibold text-ink">{pct}%</span>
                <span className="text-small text-ink-2">
                  {[
                    p.total ? `${formatBytes(p.transferred)} of ${formatBytes(p.total)}` : null,
                    p.bytesPerSecond ? `${formatBytes(p.bytesPerSecond)}/s` : null,
                    left !== null ? `about ${left < 60 ? `${left} s` : `${Math.ceil(left / 60)} min`} left` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Download progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-2"
              >
                <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
              </div>
            </div>
          }
        >
          You can keep working, and publish, while it downloads.
        </StatusCard>
      );
    }
    case 'downloaded': {
      if (runBlocks)
        return (
          <StatusCard
            tone="warn"
            icon={Clock}
            title="Restart waits for the publish to finish"
            actions={
              <>
                <Button onClick={() => setScreen('publish')}>View progress</Button>
                <Button variant="primary" icon={RotateCcw} disabled>
                  Restart to install
                </Button>
              </>
            }
          >
            A publish or rollback is running. You can restart to install {s.release.version} once it finishes. Nothing is interrupted.
          </StatusCard>
        );
      const deb = update.installKind === 'deb';
      if (later === s.release.version)
        return (
          <StatusCard
            tone="good"
            icon={CircleCheck}
            title={`Shipcove ${s.release.version} is ready to install`}
            actions={
              <Button variant="primary" icon={deb ? Lock : RotateCcw} onClick={onInstall}>
                {deb ? 'Restart and install' : 'Restart to install'}
              </Button>
            }
          >
            {deb ? 'Install it whenever you’re ready.' : 'It installs the next time you quit Shipcove.'}
          </StatusCard>
        );
      return (
        <StatusCard
          tone="good"
          icon={CircleCheck}
          title={`Shipcove ${s.release.version} is ready to install`}
          actions={
            <>
              <Button onClick={() => onLater(s.release.version)}>Later</Button>
              <Button variant="primary" icon={deb ? Lock : RotateCcw} onClick={onInstall}>
                {deb ? 'Restart and install' : 'Restart to install'}
              </Button>
            </>
          }
        >
          {deb
            ? 'Your system will ask for your password to install it, then Shipcove opens again.'
            : 'Restart Shipcove to finish. Your target hosts, settings and saved keys are kept. If you choose Later, it installs the next time you quit.'}
        </StatusCard>
      );
    }
    case 'error': {
      const offline = s.code === 'UPDATE_NETWORK';
      const retry = s.during === 'check' ? onCheck : s.during === 'download' ? onDownload : onInstall;
      return (
        <StatusCard
          tone="bad"
          icon={offline ? WifiOff : CircleAlert}
          title={s.message}
          actions={
            <>
              {s.during !== 'check' && (
                <Button variant="ghost" icon={ExternalLink} onClick={() => openExternal(s.release?.url ?? LINKS.releases)}>
                  Download from GitHub
                </Button>
              )}
              <Button icon={RefreshCw} onClick={retry}>
                Try again
              </Button>
            </>
          }
          extra={
            <div className="mt-3 pl-[54px]">
              <CodeChip code={s.code} />
            </div>
          }
        >
          {s.hint}
        </StatusCard>
      );
    }
  }
}

const INSTALL_KINDS: Record<InstallKind, { title: string; help: string; badge: string; tone: Tone }> = {
  nsis: {
    title: 'Installed with the Windows installer',
    help: 'When you restart, the installer runs quietly and Shipcove opens again. Your target hosts, settings and saved keys are kept.',
    badge: 'installs automatically',
    tone: 'good',
  },
  appimage: {
    title: 'Running from the AppImage',
    help: 'When you restart, the AppImage file is replaced with the new version. Your target hosts, settings and saved keys are kept.',
    badge: 'installs automatically',
    tone: 'good',
  },
  deb: {
    title: 'Installed from the .deb package',
    help: 'Installing needs your password, so an update installs only when you press Restart and install.',
    badge: 'asks for your password',
    tone: 'info',
  },
  none: {
    title: 'This copy can’t update itself',
    help: 'Download new versions from GitHub and install them as you did this one.',
    badge: 'manual',
    tone: 'neutral',
  },
};

function UpdateSettings({ update }: { update: UpdateState | null }) {
  const kind = INSTALL_KINDS[update?.installKind ?? 'none'];
  const canInstall = !!update?.canInstall;
  return (
    <Section title="Update settings" lead="Updates come from Shipcove’s releases on GitHub and are checked against their checksum before anything installs.">
      <SettingRow
        icon={RefreshCw}
        label="Check for updates automatically"
        help="Checks when Shipcove starts and every 6 hours. You still choose when to download and install."
        control={<PrefSwitch name="autoCheckUpdates" label="Check for updates automatically" disabled={!canInstall} />}
      />
      <SettingRow
        icon={FileText}
        label="Include test releases"
        help="Every Shipcove version is a test release (pre-release) for now. Turn this off to get stable versions only."
        control={<PrefSwitch name="includePrereleases" label="Include test releases" disabled={!canInstall} />}
      />
      <SettingRow icon={Monitor} label={kind.title} help={kind.help} control={<Badge tone={kind.tone}>{kind.badge}</Badge>} />
    </Section>
  );
}

function InstallDialog({ release, current, onClose, onConfirm }: { release: ReleaseSummary; current: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal
      title={`Restart to install Shipcove ${release.version}?`}
      icon={{ icon: RotateCcw, tone: 'primary' }}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} data-close>
            Cancel
          </Button>
          <Button variant="primary" icon={Lock} onClick={onConfirm}>
            Restart and install
          </Button>
        </>
      }
    >
      <p>Shipcove closes, your system asks for your password to install the update, and Shipcove opens again.</p>
      <dl className="mt-4 grid grid-cols-[140px_1fr] gap-y-1.5 rounded-lg bg-surface-2 px-4 py-3 text-small">
        <dt className="text-ink-3">Installed now</dt>
        <dd className="font-medium text-ink">{current}</dd>
        <dt className="text-ink-3">New version</dt>
        <dd className="font-medium text-ink">{release.version}</dd>
        <dt className="text-ink-3">Kept</dt>
        <dd className="font-medium text-ink">Target hosts, settings and saved keys</dd>
      </dl>
    </Modal>
  );
}

/* ------------------------------------------------------------------ About */

const ABOUT_LINKS: Array<{ icon: LucideIcon; title: string; text: string; url: string }> = [
  { icon: GitBranch, title: 'GitHub repository', text: 'Source code, releases and project news', url: LINKS.repository },
  { icon: BookOpen, title: 'Documentation', text: 'Setup, troubleshooting and known limitations', url: LINKS.documentation },
  { icon: Bug, title: 'Report a problem', text: 'Opens the issue tracker on GitHub', url: LINKS.issues },
  { icon: FileText, title: 'Release notes', text: 'What changed in each version', url: LINKS.releases },
];

const INSTALLED_AS: Record<InstallKind, string> = {
  nsis: 'Windows installer',
  appimage: 'AppImage',
  deb: '.deb package',
  none: 'Development or other build',
};

function AboutTab() {
  const { info, update, openSettings, showToast } = useStore();
  const version = info.data?.version ?? update?.currentVersion ?? '';
  const rows: Array<[string, string]> = [
    ['Version', version],
    ['Deployment engine', info.data?.engine.version ?? 'Not connected'],
    ['Electron', info.data?.electronVersion ?? 'Unknown'],
    ['System', [info.data?.osVersion, info.data?.arch && `(${info.data.arch})`].filter(Boolean).join(' ') || 'Unknown'],
    ['Installed as', INSTALLED_AS[update?.installKind ?? 'none']],
  ];
  const copy = async () => {
    const ok = await copyText(['Shipcove', ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n'));
    showToast(ok ? 'good' : 'bad', ok ? 'Version details copied' : 'Couldn’t copy the version details');
  };
  return (
    <div>
      <PageHeader title="About" description="Version details, project links and license." />
      <div className="flex flex-col gap-4 min-[1100px]:flex-row min-[1100px]:items-start">
        <Card className="min-w-0 flex-1 p-6">
          <div className="flex items-center gap-4">
            <Logo size={64} />
            <div>
              <p className="text-h1 font-semibold text-ink">Shipcove</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-body text-ink-2">
                Version {version}
                {update?.status.kind === 'up-to-date' && (
                  <Badge tone="good" dot>
                    up to date
                  </Badge>
                )}
                {(update?.status.kind === 'available' || update?.status.kind === 'downloaded') && <Badge tone="primary">update available</Badge>}
              </p>
            </div>
          </div>
          <p className="mt-4 text-body text-ink-2">
            Shipcove publishes a WordPress Studio site from your computer to your live WordPress site on any host, over HTTPS. The live site is backed up first, and
            every publish can be rolled back from History.
          </p>
          <dl className="mt-5 grid grid-cols-[180px_1fr] gap-y-2 rounded-lg bg-surface-2 px-4 py-3.5 text-small">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-3">{k}</dt>
                <dd className="min-w-0 font-medium break-words text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button icon={Copy} onClick={() => void copy()}>
              Copy version details
            </Button>
            <Button variant="ghost" icon={RefreshCw} onClick={() => openSettings('updates')}>
              Check for updates
            </Button>
          </div>
        </Card>
        <div className="flex flex-col gap-4 min-[1100px]:w-[400px] min-[1100px]:shrink-0">
          <Card as="div">
            <ul aria-label="Links" className="divide-y divide-line">
              {ABOUT_LINKS.map((l) => (
                <li key={l.title}>
                  <a
                    href={l.url}
                    onClick={(e) => {
                      e.preventDefault();
                      openExternal(l.url);
                    }}
                    className="flex items-center gap-3 px-5 py-3.5 text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  >
                    <IconTile icon={l.icon} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-body font-medium">{l.title}</span>
                      <span className="block text-small text-ink-2">{l.text}</span>
                    </span>
                    <ExternalLink size={16} aria-hidden="true" className="text-ink-3" />
                  </a>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-5">
            <div className="flex gap-3">
              <IconTile icon={Scale} size={32} />
              <div>
                <p className="text-body font-medium text-ink">GNU General Public License v2.0 or later</p>
                <p className="mt-0.5 text-small text-ink-2">Shipcove is free software. You can share and change it under the terms of this license.</p>
                <Button variant="link" size="sm" className="mt-2" iconRight={ExternalLink} onClick={() => openExternal(LINKS.license)}>
                  Read the license
                </Button>
              </div>
            </div>
            <p className="mt-4 border-t border-line pt-3 text-caption text-ink-3">Copyright © Sayan Dey and Shipcove contributors</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
