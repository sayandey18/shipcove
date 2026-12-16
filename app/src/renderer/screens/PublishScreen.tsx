import { useEffect, useId, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronUp, Clock, Folder, Lock, Plug, Plus, Rocket, Server, type LucideIcon } from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { RunPanel } from '../components/RunPanel';
import { Badge, Button, Callout, Card, ErrorBox, IconTile, KeyValue, Modal, PageHeader, PickMenu, Switch, Tooltip, type PickItem } from '../components/ui';
import { useSavePlugin } from '../components/useSavePlugin';
import { formatRelative, formatShortDateTime } from '../format';
import { isRunActive } from '../state/run';
import { useStore } from '../state/store';
import type { AppErrorPayload, HistoryEntry, StudioSite, TargetPublic } from '../../shared/types';

export function PublishScreen() {
  const { info, sites, targets, run, dispatchRun, selectedSiteId, selectedTargetId } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<AppErrorPayload | null>(null);
  // On by default: replacing production's users would put local (often simple) admin passwords live.
  const [preserveUsers, setPreserveUsers] = useState(true);

  const siteList = sites.data?.sites ?? [];
  const targetList = targets.data ?? [];
  const site = siteList.find((s) => s.id === selectedSiteId) ?? null;
  const target = targetList.find((t) => t.id === selectedTargetId) ?? null;

  // A publish has the whole screen while it runs and until it is put away.
  if (run.current && run.current.info.kind === 'deploy') {
    return (
      <>
        <RunPanel
          run={run.current}
          onAgain={() => {
            setError(null);
            setConfirming(true);
          }}
        />
        {confirming && site && target && (
          <ConfirmPublish
            site={site}
            target={target}
            preserveUsers={preserveUsers}
            setPreserveUsers={setPreserveUsers}
            starting={starting}
            error={error}
            onClose={() => !starting && setConfirming(false)}
            onStart={() => void start()}
          />
        )}
      </>
    );
  }

  async function start() {
    if (!site || !target) return;
    setStarting(true);
    setError(null);
    try {
      const started = await call(getApi().startDeploy(site.id, target.id, { preserveUsers }));
      dispatchRun({ type: 'started', info: started, sourceLabel: site.name, targetLabel: target.productionUrl });
      setConfirming(false);
    } catch (e) {
      setError(errorPayload(e));
    } finally {
      setStarting(false);
    }
  }

  const engineWired = !!info.data?.engine.wired;
  const listsLoaded = !!sites.data && !!targets.data;
  const needsSetup = !engineWired || (listsLoaded && (siteList.length === 0 || targetList.length === 0));

  return (
    <div>
      <PageHeader
        title="Publish"
        description="Send a WordPress Studio site to your Plesk-hosted WordPress over HTTPS. Production is backed up before anything is replaced."
      />
      {needsSetup ? (
        <SetupChecklist site={site ?? siteList[0] ?? null} siteCount={siteList.length} targetList={targetList} />
      ) : (
        <PublishCard site={site} target={target} onPublish={() => { setError(null); setConfirming(true); }} />
      )}
      {needsSetup && <HeroButton site={site} target={target} onPublish={() => setConfirming(true)} setup />}
      {!needsSetup && target && engineWired && <LastPublish target={target} />}

      {confirming && site && target && (
        <ConfirmPublish
          site={site}
          target={target}
          preserveUsers={preserveUsers}
          setPreserveUsers={setPreserveUsers}
          starting={starting}
          error={error}
          onClose={() => !starting && setConfirming(false)}
          onStart={() => void start()}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ blockers */

/** Why Publish is disabled right now, and the one thing to do about it. */
function useBlocker(site: StudioSite | null, target: TargetPublic | null, setup: boolean): { text: string; action?: { label: string; run: () => void } } | null {
  const { info, run, targets, setScreen, openTargetForm } = useStore();
  if (!info.data) return { text: 'Loading…' };
  if (!info.data.engine.wired) return { text: 'Publishing is unavailable without the deployment engine.' };
  if (isRunActive(run.current)) return { text: 'A publish or rollback is already running.', action: { label: 'View progress', run: () => setScreen('history') } };
  if (setup && targets.data && targets.data.length === 0 && site) return { text: 'Add a Plesk target to publish.' };
  if (!site) return { text: 'Pick a Studio site to publish.' };
  if (!target) return { text: 'Pick a Plesk target.' };
  if (!target.hasSecret)
    return { text: 'This target has no saved secret. Edit it and add one.', action: { label: 'Edit target', run: () => openTargetForm({ kind: 'edit', id: target.id }) } };
  return null;
}

function HeroButton({ site, target, onPublish, setup }: { site: StudioSite | null; target: TargetPublic | null; onPublish: () => void; setup?: boolean }) {
  const blocker = useBlocker(site, target, !!setup);
  return (
    <div className={`flex flex-col gap-2 ${setup ? 'mt-6 items-start' : 'mt-6 items-center'}`}>
      <Button variant="primary" size="lg" icon={Rocket} onClick={onPublish} disabled={!!blocker} className={setup ? '' : 'min-w-44'}>
        Publish to Plesk
      </Button>
      <p className="text-body text-ink-2">{blocker ? blocker.text : 'Production is backed up first. You can roll back from History.'}</p>
      {blocker?.action && (
        <Button variant="link" iconRight={ArrowRight} onClick={blocker.action.run}>
          {blocker.action.label}
        </Button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ setup checklist */

function SetupChecklist({ site, siteCount, targetList }: { site: StudioSite | null; siteCount: number; targetList: TargetPublic[] }) {
  const { info, setScreen, openTargetForm, pluginSavedTo } = useStore();
  const plugin = useSavePlugin();
  const storageOk = info.data?.storage.available !== false;
  const tested = targetList.some((t) => t.lastConnection?.ok);

  const steps: Array<{
    icon: LucideIcon;
    title: string;
    todo: string;
    done: string | null;
    button: (primary: boolean) => React.ReactNode;
  }> = [
    {
      icon: Folder,
      title: 'Find your Studio site',
      todo: 'Create a site in WordPress Studio, or add a site folder if Studio keeps it somewhere else.',
      done: siteCount === 0 ? null : siteCount === 1 && site ? `${site.name} found` : `${siteCount} Studio sites found`,
      button: (primary: boolean) => (
        <Button variant={primary ? 'primary' : 'secondary'} onClick={() => setScreen('sites')} className="min-w-[154px]">
          Open Studio sites
        </Button>
      ),
    },
    {
      icon: Plug,
      title: 'Install the receiver plugin on your Plesk site',
      todo: 'Save the plugin ZIP, upload it in WordPress under Plugins › Add New › Upload Plugin, activate it, then create an access key under Settings › WPShip.',
      // Only what WPShip can see: a working connection proves the plugin is installed.
      done: tested ? 'Receiver plugin installed' : targetList.length > 0 ? 'Access key added' : pluginSavedTo ? 'Plugin ZIP saved' : null,
      button: (primary: boolean) => (
        <Button variant={primary ? 'primary' : 'secondary'} onClick={() => void plugin.save()} busy={plugin.busy} className="min-w-[154px]">
          Save plugin ZIP…
        </Button>
      ),
    },
    {
      icon: Server,
      title: 'Add a Plesk target',
      todo: 'Paste the connection string from Settings › WPShip on the production site.',
      done: targetList.length === 0 ? null : targetList.length === 1 ? `${targetList[0]!.name} added` : `${targetList.length} targets added`,
      button: (primary: boolean) => (
        <Tooltip tip={storageOk ? null : 'Needs secure storage'}>
          <Button variant={primary ? 'primary' : 'secondary'} onClick={() => openTargetForm({ kind: 'add' })} disabled={!storageOk} className="min-w-[154px]">
            Add target
          </Button>
        </Tooltip>
      ),
    },
  ];

  const doneCount = steps.filter((s) => s.done).length;
  // Steps 1 and 3 decide whether Publish works; step 2 is advice.
  const next = steps.findIndex((s, i) => !s.done && (i !== 1 || !steps[2]!.done));
  const engineWired = !!info.data?.engine.wired;

  return (
    <Card className="p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-h2 font-semibold text-ink">Get set up</h2>
        <Badge tone={doneCount ? 'primary' : 'neutral'}>
          {doneCount} of 3
        </Badge>
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={3} aria-valuenow={doneCount}>
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(doneCount / 3) * 100}%` }} />
      </div>
      <ol className="mt-5 space-y-2">
        {steps.map((s, i) => {
          const isNext = engineWired && i === next && doneCount > 0;
          return (
            <li
              key={s.title}
              className={`flex items-center gap-4 rounded-xl border px-3 py-5 ${isNext ? 'border-primary/40 bg-primary-tint' : 'border-line bg-surface'}`}
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-caption font-semibold ${
                  isNext ? 'bg-primary text-on-primary' : 'bg-surface-2 text-ink-2'
                }`}
              >
                {i + 1}
              </span>
              {s.done ? <IconTile icon={Check} tone="good" size={36} /> : <IconTile icon={s.icon} tone={isNext ? 'primary' : 'neutral'} size={36} className={isNext ? '!bg-surface' : ''} />}
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-body font-semibold text-ink">
                  {s.title}
                  {isNext && <span className="inline-flex h-5 items-center rounded-full bg-surface px-2 text-caption font-medium text-primary-ink">Next step</span>}
                </p>
                <p className={`mt-0.5 text-small ${s.done ? 'font-medium text-success-ink' : 'text-ink-2'}`}>{s.done ?? s.todo}</p>
              </div>
              {s.button(isNext)}
            </li>
          );
        })}
      </ol>
      {plugin.error && (
        <div className="mt-4">
          <ErrorBox error={plugin.error} title="Couldn't save the plugin ZIP" />
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ from → to */

function PublishCard({ site, target, onPublish }: { site: StudioSite | null; target: TargetPublic | null; onPublish: () => void }) {
  const { sites, targets, setSelectedSiteId, setSelectedTargetId, setScreen, openTargetForm, run } = useStore();
  const running = isRunActive(run.current);
  const siteItems: PickItem[] = (sites.data?.sites ?? []).map((s) => ({
    id: s.id,
    title: s.name,
    subtitle: s.path,
    badge: <DatabaseBadge site={s} />,
  }));
  const targetItems: PickItem[] = (targets.data ?? []).map((t) => ({
    id: t.id,
    title: t.name,
    subtitle: t.productionUrl,
    name: `${t.name} (${t.productionUrl})`,
    badge: <ConnectionBadge target={t} />,
  }));

  return (
    <Card className="p-6">
      <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-4">
        <Tile
          icon={Folder}
          label="From"
          picker={
            <PickMenu
              label="Studio sites"
              items={siteItems}
              selectedId={site?.id ?? null}
              onPick={setSelectedSiteId}
              align="start"
              width={360}
              trigger={(p) => <ChangeButton {...p} what="Studio site" disabled={running} chosen={!!site} />}
              footer={(close) => (
                <MenuFooterButton
                  label="Add a site folder"
                  onClick={() => {
                    close();
                    setScreen('sites');
                  }}
                />
              )}
            />
          }
        >
          {site ? (
            <>
              <p className="truncate text-h2 font-semibold text-ink">{site.name}</p>
              <p className="mt-1 truncate font-mono text-caption text-ink-2" title={site.path}>
                {site.path}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <DatabaseBadge site={site} />
                {(site.wpVersion || site.phpVersion) && (
                  <Badge>{[site.wpVersion && `WordPress ${site.wpVersion}`, site.phpVersion && `PHP ${site.phpVersion}`].filter(Boolean).join(' · ')}</Badge>
                )}
              </div>
            </>
          ) : (
            <Unpicked text={`Choose one of your ${siteItems.length} Studio sites.`} />
          )}
        </Tile>

        <div className="flex flex-col items-center justify-center gap-2 px-4">
          <ArrowRight size={24} className="text-primary" aria-hidden="true" />
          <span className="inline-flex h-6 items-center gap-1 rounded-md bg-surface-2 px-2 text-caption font-medium text-ink-2">
            <Lock size={12} aria-hidden="true" /> HTTPS
          </span>
        </div>

        <Tile
          icon={Server}
          label="To"
          picker={
            <PickMenu
              label="Plesk targets"
              items={targetItems}
              selectedId={target?.id ?? null}
              onPick={setSelectedTargetId}
              width={320}
              trigger={(p) => <ChangeButton {...p} what="Plesk target" disabled={running} chosen={!!target} />}
              footer={(close) => (
                <MenuFooterButton
                  label="Add a target"
                  onClick={() => {
                    close();
                    openTargetForm({ kind: 'add' });
                  }}
                />
              )}
            />
          }
        >
          {target ? (
            <>
              <p className="truncate text-h2 font-semibold text-ink">{target.name}</p>
              <a
                href={target.productionUrl}
                onClick={(e) => {
                  e.preventDefault();
                  window.open(target.productionUrl, '_blank', 'noopener');
                }}
                className="mt-1 block truncate text-body text-primary hover:underline"
              >
                {target.productionUrl}
              </a>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <ConnectionBadge target={target} />
                <span className="text-small text-ink-2">
                  {target.lastConnection ? `Last checked ${formatRelative(target.lastConnection.checkedAt)}` : 'No connection test yet'}
                </span>
              </div>
            </>
          ) : (
            <Unpicked text={`Choose one of your ${targetItems.length} Plesk targets.`} />
          )}
        </Tile>
      </div>
      <HeroButton site={site} target={target} onPublish={onPublish} />
    </Card>
  );
}

function Tile({ icon, label, picker, children }: { icon: LucideIcon; label: string; picker: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-canvas p-4">
      <div className="flex items-center gap-2.5">
        <IconTile icon={icon} size={32} className="border border-line bg-surface" />
        <span className="text-body font-semibold text-ink-2">{label}</span>
        <div className="ml-auto">{picker}</div>
      </div>
      <div className="mt-4 min-h-[96px]">{children}</div>
    </div>
  );
}

function Unpicked({ text }: { text: string }) {
  return (
    <div className="flex h-full flex-col justify-center">
      <p className="text-h2 font-semibold text-ink-4">Nothing picked</p>
      <p className="mt-1 text-small text-ink-2">{text}</p>
    </div>
  );
}

function ChangeButton({ open, toggle, id, what, disabled, chosen }: { open: boolean; toggle: () => void; id: string; what: string; disabled: boolean; chosen: boolean }) {
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={disabled}
      aria-expanded={open}
      aria-haspopup="listbox"
      aria-controls={open ? id : undefined}
      aria-label={`${chosen ? 'Change' : 'Choose'} ${what}`}
      className={`inline-flex h-8 items-center gap-1 rounded-md px-2 text-body font-medium text-primary hover:bg-primary-tint focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:text-ink-4 disabled:hover:bg-transparent ${
        open ? 'bg-primary-tint' : ''
      }`}
    >
      {chosen ? 'Change' : 'Choose'}
      {open ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
    </button>
  );
}

function MenuFooterButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-body font-medium text-primary hover:bg-primary-tint">
      <Plus size={16} aria-hidden="true" /> {label}
    </button>
  );
}

export function DatabaseBadge({ site }: { site: StudioSite }) {
  if (site.database === 'unknown') return <Badge tone="warn">database unknown</Badge>;
  return <Badge>{site.database === 'sqlite' ? 'SQLite' : 'MySQL'}</Badge>;
}

export function ConnectionBadge({ target, dot = true }: { target: TargetPublic; dot?: boolean }) {
  if (!target.hasSecret) return <Badge tone="warn" dot={dot}>no secret saved</Badge>;
  if (!target.lastConnection) return <Badge dot={dot}>not tested</Badge>;
  return target.lastConnection.ok ? (
    <Badge tone="good" dot={dot}>
      connected
    </Badge>
  ) : (
    <Badge tone="bad" dot={dot}>
      connection failed
    </Badge>
  );
}

/* ------------------------------------------------------------------ last publish */

function LastPublish({ target }: { target: TargetPublic }) {
  const { run, setScreen, setSelectedTargetId } = useStore();
  const [entry, setEntry] = useState<{ targetId: string; job: HistoryEntry | null } | null>(null);
  const lastRunEnd = run.current?.outcome?.finishedAt ?? '';

  useEffect(() => {
    let cancelled = false;
    call(getApi().listHistory(target.id)).then(
      (list) => !cancelled && setEntry({ targetId: target.id, job: list.find((j) => j.kind === 'deploy') ?? null }),
      // The bar is a convenience; History shows the error if the server can't be reached.
      () => !cancelled && setEntry({ targetId: target.id, job: null }),
    );
    return () => {
      cancelled = true;
    };
  }, [target.id, lastRunEnd]);

  const job = entry?.targetId === target.id ? entry.job : null;
  if (!job) return null;
  const tone = job.status === 'completed' ? 'text-success-ink' : job.status === 'failed' ? 'text-danger-ink' : 'text-ink-2';
  const dot = job.status === 'completed' ? 'bg-success' : job.status === 'failed' ? 'bg-danger' : 'bg-ink-4';
  return (
    <Card className="mt-[clamp(24px,calc(100vh-575px),232px)] flex h-[52px] items-center gap-2.5 px-4">
      <Clock size={16} className="text-ink-2" aria-hidden="true" />
      <p className="text-body font-semibold text-ink">Last publish</p>
      <div className="ml-auto flex items-center gap-2 text-body text-ink-2">
        <span>{formatShortDateTime(job.finishedAt ?? job.createdAt)}</span>
        <span aria-hidden="true">·</span>
        <span className={`inline-flex items-center gap-1.5 ${tone}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
          {job.status}
        </span>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          className="font-medium text-primary hover:underline"
          onClick={() => {
            setSelectedTargetId(target.id);
            setScreen('history');
          }}
        >
          View in History
        </button>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ confirm */

function ConfirmPublish({
  site,
  target,
  preserveUsers,
  setPreserveUsers,
  starting,
  error,
  onClose,
  onStart,
}: {
  site: StudioSite;
  target: TargetPublic;
  preserveUsers: boolean;
  setPreserveUsers: (v: boolean) => void;
  starting: boolean;
  error: AppErrorPayload | null;
  onClose: () => void;
  onStart: () => void;
}) {
  const keepId = useId();
  return (
    <Modal
      title="Publish this site to production?"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={starting} data-close>
            Cancel
          </Button>
          {preserveUsers ? (
            <Button variant="primary" onClick={onStart} busy={starting}>
              Publish now
            </Button>
          ) : (
            <Button variant="danger" onClick={onStart} busy={starting}>
              Publish and replace users
            </Button>
          )}
        </>
      }
    >
      <KeyValue
        items={[
          [
            'From',
            <span key="s">
              <span className="font-semibold">{site.name}</span>
              <span className="mt-1 block truncate font-mono text-caption text-ink-2" title={site.path}>
                {site.path}
              </span>
            </span>,
          ],
          ['To', <span key="t" className="font-semibold text-primary">{target.productionUrl}</span>],
          ['Target', <span key="n" className="font-semibold">{target.name}</span>],
          [
            'Database',
            site.database === 'sqlite' ? 'SQLite in Studio, converted for MySQL on the server' : site.database === 'mysql' ? 'MySQL' : 'Detected during export',
          ],
        ]}
      />
      <div className="mt-5 flex items-start gap-6">
        <div className="flex-1">
          <p id={keepId} className="text-body font-semibold text-ink">
            Keep production's user accounts
          </p>
          <p className="mt-1 text-body text-ink-2">Recommended. Production's users and passwords stay as they are, so post authors must already exist there.</p>
        </div>
        <Switch checked={preserveUsers} onChange={setPreserveUsers} labelledBy={keepId} disabled={starting} />
      </div>
      <div className="mt-4 space-y-3">
        {!preserveUsers && (
          <Callout tone="danger" title="The live site's users will be replaced.">
            Every user account and password on {target.productionUrl} will be replaced by the ones from your local Studio site. If your local admin password is
            simple, it will become the live admin password.
          </Callout>
        )}
        <Callout tone="warning">
          This replaces the database and the wp-content folders in the package (themes, plugins, uploads and so on) on {target.productionUrl}. The server backs up
          production first and only switches over at the end; you can roll back from History.
        </Callout>
        {error && <ErrorBox error={error} title="Couldn't start publishing" />}
      </div>
    </Modal>
  );
}
