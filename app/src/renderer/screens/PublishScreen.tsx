import { useEffect, useId, useState } from 'react';
import { ArrowRight, Check, ChevronDown, Download, ChevronUp, CircleCheck, Folder, Info, Lock, Plug, Plus, RefreshCw, Rocket, Server, ShieldCheck, TriangleAlert, Undo2, Users, X, type LucideIcon } from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { KeepLiveData } from '../components/KeepLiveData';
import { allowedKeepData, publishChoiceOrDefault, rememberedChoice } from '../keep-data';
import { PublishPreview, usePublishPreview } from '../components/PublishPreview';
import { PublishScopePicker } from '../components/PublishScopePicker';
import { RunPanel } from '../components/RunPanel';
import { Badge, Button, Callout, Card, ErrorBox, IconTile, KeyValue, Modal, PageHeader, PickMenu, Switch, Tooltip, type PickItem } from '../components/ui';
import { useSavePlugin } from '../components/useSavePlugin';
import { formatBytes, formatRelative, formatShortDateTime } from '../format';
import { isRunActive } from '../state/run';
import { useStore } from '../state/store';
import { BUNDLED_RECEIVER_VERSION, isReceiverOutdated, UPDATE_RECEIVER_STEPS } from '../../shared/receiver';
import { diskSpaceCheck, KEEP_GROUP_INFO, OPEN_JOB_STATUSES, receiverCanKeepData, type AppErrorPayload, type DeployOptions, type HistoryEntry, type KeepGroupId, type PublishScope, type StudioSite, type TargetPublic } from '../../shared/types';

export function PublishScreen() {
  const { info, sites, targets, run, dispatchRun, selectedSiteId, selectedTargetId } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<AppErrorPayload | null>(null);
  // On by default: replacing production's users would put local (often simple) admin passwords live.
  const [preserveUsers, setPreserveUsers] = useState(true);
  // Off by default: keeping live data is chosen per target host.
  const [keepData, setKeepData] = useState<KeepGroupId[]>([]);

  const siteList = sites.data?.sites ?? [];
  const targetList = targets.data ?? [];
  const site = siteList.find((s) => s.id === selectedSiteId) ?? null;
  const target = targetList.find((t) => t.id === selectedTargetId) ?? null;

  // Start with the choices of the last publish to this target host (the defaults before the first).
  const targetId = target?.id ?? null;
  useEffect(() => {
    let live = true;
    const apply = (choice: DeployOptions | null) => {
      if (!live) return;
      const next = publishChoiceOrDefault(choice);
      setPreserveUsers(next.preserveUsers);
      setKeepData(next.keepData);
    };
    if (!targetId) {
      apply(null);
      return;
    }
    getApi()
      .publishChoices(targetId)
      .then((r) => apply(r.ok ? r.value : null), () => apply(null));
    return () => {
      live = false;
    };
  }, [targetId]);

  // A publish has the whole screen while it runs and until it is put away.
  // Finishing a publish left unfinished is shown on History, where it was started.
  if (run.current && run.current.info.kind === 'deploy' && !run.current.info.resumes) {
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
            keepData={keepData}
            setKeepData={setKeepData}
            starting={starting}
            error={error}
            onClose={() => !starting && setConfirming(false)}
            onStart={(keep, scope) => void start(keep, scope)}
          />
        )}
      </>
    );
  }

  async function start(keep: KeepGroupId[], scope: PublishScope) {
    if (!site || !target) return;
    setStarting(true);
    setError(null);
    try {
      // Users and live data are about the database, which a files-only publish leaves alone.
      const options: DeployOptions =
        scope === 'files' ? { scope, preserveUsers: true } : { ...(scope === 'database' ? { scope } : {}), preserveUsers, ...(keep.length ? { keepData: keep } : {}) };
      const started = await call(getApi().startDeploy(site.id, target.id, options));
      dispatchRun({ type: 'started', info: started, sourceLabel: site.name, targetLabel: target.productionUrl });
      setConfirming(false);
      // The next publish to this target host starts with these switches. The
      // switches as set are kept, including live data this site doesn't have, so
      // publishing another site there doesn't forget them.
      void getApi()
        .rememberPublishChoices(target.id, rememberedChoice(preserveUsers, keepData))
        .catch(() => undefined);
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
        description="Send a WordPress Studio site to your live WordPress site over HTTPS. Production is backed up before anything is replaced."
      />
      {needsSetup ? (
        <SetupChecklist site={site ?? siteList[0] ?? null} siteCount={siteList.length} targetList={targetList} />
      ) : (
        <PublishCard site={site} target={target} preserveUsers={preserveUsers} onPublish={() => { setError(null); setConfirming(true); }} />
      )}
      {needsSetup && <HeroButton site={site} target={target} onPublish={() => setConfirming(true)} setup />}

      {confirming && site && target && (
        <ConfirmPublish
          site={site}
          target={target}
          preserveUsers={preserveUsers}
          setPreserveUsers={setPreserveUsers}
          keepData={keepData}
          setKeepData={setKeepData}
          starting={starting}
          error={error}
          onClose={() => !starting && setConfirming(false)}
          onStart={(keep, scope) => void start(keep, scope)}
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
  if (isRunActive(run.current))
    return run.current?.info.kind === 'pull'
      ? { text: 'A pull into a Studio site is running.', action: { label: 'View progress', run: () => setScreen('sites') } }
      : { text: 'A publish or rollback is already running.', action: { label: 'View progress', run: () => setScreen('history') } };
  if (setup && targets.data && targets.data.length === 0 && site) return { text: 'Add a target host to publish.' };
  if (!site) return { text: 'Pick a Studio site to publish.' };
  if (!target) return { text: 'Pick a target host.' };
  if (!target.hasSecret)
    return { text: 'This target has no saved secret. Edit it and add one.', action: { label: 'Edit target', run: () => openTargetForm({ kind: 'edit', id: target.id }) } };
  return null;
}

function HeroButton({ site, target, onPublish, setup }: { site: StudioSite | null; target: TargetPublic | null; onPublish: () => void; setup?: boolean }) {
  const blocker = useBlocker(site, target, !!setup);
  return (
    <div className={`flex flex-col gap-2 ${setup ? 'mt-6 items-start' : 'mt-6 items-center'}`}>
      <Button variant="primary" size="lg" icon={Rocket} onClick={onPublish} disabled={!!blocker} className={setup ? '' : 'min-w-44'}>
        Publish to live site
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
      title: 'Install the receiver plugin on your live site',
      todo: 'Save the plugin ZIP, upload it in WordPress under Plugins › Add New › Upload Plugin, activate it, then create an access key under Settings › Shipcove.',
      // Only what Shipcove can see: a working connection proves the plugin is installed.
      done: tested ? 'Receiver plugin installed' : targetList.length > 0 ? 'Access key added' : pluginSavedTo ? 'Plugin ZIP saved' : null,
      button: (primary: boolean) => (
        <Button variant={primary ? 'primary' : 'secondary'} onClick={() => void plugin.save()} busy={plugin.busy} className="min-w-[154px]">
          Save plugin ZIP…
        </Button>
      ),
    },
    {
      icon: Server,
      title: 'Add a target host',
      todo: 'Paste the connection string from Settings › Shipcove on the production site.',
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
              className={`flex items-center gap-4 rounded-lg border px-3 py-5 ${isNext ? 'border-primary/40 bg-primary-tint' : 'border-line bg-surface'}`}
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

/* ------------------------------------------------------------------ from → to, checks and the action rail */

function PublishCard({ site, target, preserveUsers, onPublish }: { site: StudioSite | null; target: TargetPublic | null; preserveUsers: boolean; onPublish: () => void }) {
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
    <div className="grid grid-cols-1 items-start gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card className="p-5">
          <RouteEnd
            icon={Folder}
            tone="neutral"
            label="From · Studio site on this computer"
            picker={
              <PickMenu
                label="Studio sites"
                items={siteItems}
                selectedId={site?.id ?? null}
                onPick={setSelectedSiteId}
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
                <p className="mt-0.5 truncate font-mono text-caption text-ink-2" title={site.path}>
                  {site.path}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <DatabaseBadge site={site} />
                  {(site.wpVersion || site.phpVersion) && (
                    <Badge>{[site.wpVersion && `WordPress ${site.wpVersion}`, site.phpVersion && `PHP ${site.phpVersion}`].filter(Boolean).join(' · ')}</Badge>
                  )}
                </div>
              </>
            ) : (
              <Unpicked text={`Choose one of your ${siteItems.length} Studio sites.`} />
            )}
          </RouteEnd>

          <div className="flex h-10 items-center gap-3.5" aria-hidden="true">
            <div className="flex w-10 shrink-0 justify-center self-stretch">
              <span className="w-0.5 bg-linear-to-b from-line to-primary" />
            </div>
            <span className="inline-flex h-[22px] items-center gap-1 rounded-full border border-line bg-surface px-2 text-caption font-medium text-ink-2">
              <Lock size={12} /> Sent over HTTPS
            </span>
          </div>

          <RouteEnd
            icon={Server}
            tone="primary"
            label="To · Target host"
            picker={
              <PickMenu
                label="Target hosts"
                items={targetItems}
                selectedId={target?.id ?? null}
                onPick={setSelectedTargetId}
                width={320}
                trigger={(p) => <ChangeButton {...p} what="target host" disabled={running} chosen={!!target} />}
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
                  className="mt-0.5 block truncate text-body text-primary hover:underline"
                >
                  {target.productionUrl}
                </a>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <ConnectionBadge target={target} />
                  <span className="text-small text-ink-2">
                    {target.lastConnection ? `Last checked ${formatRelative(target.lastConnection.checkedAt)}` : 'No connection test yet'}
                  </span>
                </div>
              </>
            ) : (
              <Unpicked text={`Choose one of your ${targetItems.length} target hosts.`} />
            )}
          </RouteEnd>
        </Card>

        {target && <ChecksCard key={target.id} site={site} target={target} />}
      </div>

      <ActionRail site={site} target={target} preserveUsers={preserveUsers} onPublish={onPublish} />
    </div>
  );
}

function RouteEnd({
  icon,
  tone,
  label,
  picker,
  children,
}: {
  icon: LucideIcon;
  tone: 'neutral' | 'primary';
  label: string;
  picker: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3.5">
      <IconTile icon={icon} tone={tone} size={40} />
      <div className="min-w-0 flex-1">
        <p className="text-caption font-medium text-ink-3">{label}</p>
        <div className="mt-0.5">{children}</div>
      </div>
      <div className="shrink-0">{picker}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ before you publish */

type CheckState = 'pass' | 'note' | 'fail';
interface CheckRow {
  key: string;
  state: CheckState;
  text: string;
  meta?: string;
  action?: React.ReactNode;
}

/** "8.3" from "8.3.14", to compare PHP versions without the patch number. */
function majorMinor(v: string): string {
  return v.split('.').slice(0, 2).join('.');
}

/** Only what Shipcove already knows: the engine, the saved secret and the last connection test. */
function ChecksCard({ site, target }: { site: StudioSite | null; target: TargetPublic }) {
  const { info, run, refreshTargets, openTargetForm } = useStore();
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<AppErrorPayload | null>(null);
  const plugin = useSavePlugin();
  const running = isRunActive(run.current);
  const conn = target.lastConnection;

  async function test() {
    setTesting(true);
    setTestError(null);
    try {
      await call(getApi().testTarget(target.id));
    } catch (e) {
      setTestError(errorPayload(e));
    } finally {
      setTesting(false);
      await refreshTargets();
    }
  }

  const testButton = (label: string) => (
    <Button variant="link" size="sm" icon={RefreshCw} busy={testing} disabled={running || !target.hasSecret} onClick={() => void test()}>
      {label}
    </Button>
  );

  const rows: CheckRow[] = [
    info.data?.engine.wired
      ? { key: 'engine', state: 'pass', text: 'Deployment engine is connected', meta: 'This computer' }
      : { key: 'engine', state: 'fail', text: 'Deployment engine is not connected' },
    target.hasSecret
      ? { key: 'secret', state: 'pass', text: 'Access key is saved for this target', meta: 'Secure storage' }
      : {
          key: 'secret',
          state: 'fail',
          text: 'No secret is saved for this target',
          action: (
            <Button variant="link" size="sm" onClick={() => openTargetForm({ kind: 'edit', id: target.id })}>
              Edit target
            </Button>
          ),
        },
    !conn
      ? { key: 'conn', state: 'note', text: 'Connection not tested yet', action: testButton('Test now') }
      : conn.ok
        ? { key: 'conn', state: 'pass', text: 'Connection test passed', meta: formatRelative(conn.checkedAt), action: testButton('Test again') }
        : { key: 'conn', state: 'fail', text: 'Last connection test failed', meta: formatRelative(conn.checkedAt), action: testButton('Test again') },
  ];

  if (conn?.ok && conn.pluginVersion) {
    rows.push(
      isReceiverOutdated(conn.pluginVersion)
        ? {
            key: 'plugin',
            state: 'note',
            text: `Receiver plugin ${conn.pluginVersion} is older than ${BUNDLED_RECEIVER_VERSION}, which comes with this app`,
            action: (
              <Button variant="link" size="sm" icon={Download} busy={plugin.busy} onClick={() => void plugin.save()}>
                Save plugin ZIP
              </Button>
            ),
          }
        : { key: 'plugin', state: 'pass', text: `Receiver plugin ${conn.pluginVersion} answered`, meta: 'On the server' },
    );
  }
  if (conn?.ok && (conn.wpVersion || conn.phpVersion)) {
    const parts = [conn.wpVersion && `WordPress ${conn.wpVersion}`, conn.phpVersion && `PHP ${conn.phpVersion}`].filter(Boolean).join(' and ');
    const phpDiffers = !!(site?.phpVersion && conn.phpVersion && majorMinor(site.phpVersion) !== majorMinor(conn.phpVersion));
    rows.push(
      phpDiffers
        ? { key: 'versions', state: 'note', text: `Server runs ${parts}`, meta: `Your site: PHP ${site!.phpVersion}` }
        : { key: 'versions', state: 'pass', text: `Server runs ${parts}`, meta: 'On the server' },
    );
  }

  if (conn?.ok) {
    const free = conn.diskFreeBytes;
    const space = diskSpaceCheck(free);
    if (free === undefined) rows.push({ key: 'disk', state: 'note', text: "Test the connection again to see the server's free disk space" });
    else if (space.state === 'unknown') rows.push({ key: 'disk', state: 'note', text: "The server doesn't say how much disk space is free", meta: 'Its host hides it' });
    else if (space.state === 'low') rows.push({ key: 'disk', state: 'note', text: `Only ${formatBytes(free!)} of disk space is free on the server`, meta: 'At the last test' });
    else rows.push({ key: 'disk', state: 'pass', text: `${formatBytes(free!)} of disk space is free on the server`, meta: 'At the last test' });
  }

  const passed = rows.filter((r) => r.state === 'pass').length;
  const notes = rows.filter((r) => r.state === 'note').length;
  const fails = rows.filter((r) => r.state === 'fail').length;
  const summary =
    fails > 0 ? (
      <Badge tone="bad">{fails} to fix</Badge>
    ) : notes > 0 ? (
      <Badge tone="info">
        {passed} passed · {notes} to look at
      </Badge>
    ) : (
      <Badge tone="good">All {passed} passed</Badge>
    );

  return (
    <Card className="px-5 pt-4 pb-2">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h2 className="text-body font-semibold text-ink">Before you publish</h2>
        {summary}
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.key} className="flex min-h-11 items-center gap-3 border-t border-line px-1 py-2">
            <CheckMark state={r.state} />
            <span className="min-w-0 flex-1 text-body text-ink">{r.text}</span>
            <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
              {r.meta && <span className="text-small whitespace-nowrap text-ink-2">{r.meta}</span>}
              {r.action}
            </span>
          </li>
        ))}
      </ul>
      {testError && (
        <div className="mt-2 mb-2">
          <ErrorBox error={testError} title="Connection test failed" />
        </div>
      )}
      {plugin.error && (
        <div className="mt-2 mb-2">
          <ErrorBox error={plugin.error} title="Couldn't save the plugin ZIP" />
        </div>
      )}
      {plugin.saved && (
        <p className="mt-1 mb-2 px-1 text-small text-ink-2">
          Saved to <span className="font-mono break-all">{plugin.saved}</span>. {UPDATE_RECEIVER_STEPS}
        </p>
      )}
    </Card>
  );
}

function CheckMark({ state }: { state: CheckState }) {
  const look = state === 'pass' ? 'bg-success-tint text-success' : state === 'note' ? 'bg-info-tint text-info' : 'bg-danger-tint text-danger';
  const Icon = state === 'pass' ? Check : state === 'note' ? Info : X;
  const label = state === 'pass' ? 'Passed' : state === 'note' ? 'Note' : 'Needs fixing';
  return (
    <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${look}`} role="img" aria-label={label}>
      <Icon size={13} strokeWidth={2.5} aria-hidden="true" />
    </span>
  );
}

/* ------------------------------------------------------------------ action rail */

function ActionRail({ site, target, preserveUsers, onPublish }: { site: StudioSite | null; target: TargetPublic | null; preserveUsers: boolean; onPublish: () => void }) {
  const blocker = useBlocker(site, target, false);
  const conn = target?.lastConnection;

  const status = blocker
    ? { icon: TriangleAlert, look: 'bg-warning-tint text-warning', title: 'Not ready yet', sub: 'One thing to sort out first' }
    : !conn
      ? { icon: Info, look: 'bg-info-tint text-info', title: 'Ready to publish', sub: "The connection hasn't been tested yet" }
      : !conn.ok
        ? { icon: Info, look: 'bg-info-tint text-info', title: 'Ready to publish', sub: 'The last connection test failed' }
        : { icon: CircleCheck, look: 'bg-success-tint text-success', title: 'Ready to publish', sub: 'Everything checks out' };
  const StatusIcon = status.icon;

  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-center gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${status.look}`} aria-hidden="true">
          <StatusIcon size={22} />
        </span>
        <div className="min-w-0">
          <h2 className="text-h2 font-semibold text-ink">{status.title}</h2>
          <p className="text-small text-ink-2">{status.sub}</p>
        </div>
      </div>

      {blocker ? (
        <p className="mt-4 text-body text-ink-2">{blocker.text}</p>
      ) : (
        site &&
        target && (
          <p className="mt-4 text-body text-ink-2 [overflow-wrap:anywhere]">
            <span className="font-semibold text-ink">{site.name}</span> will replace the live site at{' '}
            <span className="font-semibold text-ink">{target.productionUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>.
          </p>
        )
      )}

      <Button variant="primary" size="lg" icon={Rocket} onClick={onPublish} disabled={!!blocker} className="mt-4 w-full">
        Publish to live site
      </Button>
      {blocker?.action && (
        <Button variant="link" iconRight={ArrowRight} onClick={blocker.action.run} className="mt-3 self-start">
          {blocker.action.label}
        </Button>
      )}

      <ul className="mt-4 space-y-2.5">
        <SafetyLine icon={ShieldCheck}>Production is backed up first.</SafetyLine>
        <SafetyLine icon={Undo2}>You can roll back from History.</SafetyLine>
        <SafetyLine icon={Users}>
          {preserveUsers ? "Production's user accounts are kept." : "Production's user accounts will be replaced."} You can change this before it starts.
        </SafetyLine>
      </ul>

      {target && <LastPublish target={target} />}
    </Card>
  );
}

function SafetyLine({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-small text-ink-2">
      <Icon size={16} className="mt-px shrink-0 text-ink-3" aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

/* ------------------------------------------------------------------ last publish */

function LastPublish({ target }: { target: TargetPublic }) {
  const { run, setScreen, setSelectedTargetId } = useStore();
  const [entry, setEntry] = useState<{ targetId: string; job: HistoryEntry | null; unfinished: HistoryEntry | null; failed: boolean } | null>(null);
  const lastRunEnd = run.current?.outcome?.finishedAt ?? '';

  useEffect(() => {
    let cancelled = false;
    call(getApi().listHistory(target.id)).then(
      (list) =>
        !cancelled &&
        setEntry({
          targetId: target.id,
          job: list.find((j) => j.kind === 'deploy') ?? null,
          unfinished: list.find((j) => OPEN_JOB_STATUSES.includes(j.status)) ?? null,
          failed: false,
        }),
      // A convenience only; History shows the error if the server can't be reached.
      () => !cancelled && setEntry({ targetId: target.id, job: null, unfinished: null, failed: true }),
    );
    return () => {
      cancelled = true;
    };
  }, [target.id, lastRunEnd]);

  const current = entry?.targetId === target.id ? entry : null;
  if (!current || current.failed) return null;
  const job = current.job;
  const tone = !job ? 'neutral' : job.status === 'completed' ? 'good' : job.status === 'failed' ? 'bad' : 'neutral';

  return (
    <div className="mt-5 border-t border-line pt-4">
      <p className="text-caption font-medium text-ink-3">Last publish</p>
      {job ? (
        <>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span className="text-body font-semibold text-ink">{formatShortDateTime(job.finishedAt ?? job.createdAt)}</span>
            <Badge tone={tone} dot>
              {job.status}
            </Badge>
          </div>
          {current.unfinished && (
            <p className="mt-1.5 text-small text-warning-ink">
              A {current.unfinished.kind === 'deploy' ? 'publish' : 'rollback'} on this site hasn't finished, so new publishes are turned down. Resume or cancel
              it in History.
            </p>
          )}
          <Button
            variant="link"
            iconRight={ArrowRight}
            className="mt-2"
            onClick={() => {
              setSelectedTargetId(target.id);
              setScreen('history');
            }}
          >
            View in History
          </Button>
        </>
      ) : (
        <p className="mt-1.5 text-small text-ink-2">Nothing published to this target yet.</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ small parts */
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


/* ------------------------------------------------------------------ confirm */

function ConfirmPublish({
  site,
  target,
  preserveUsers,
  setPreserveUsers,
  keepData,
  setKeepData,
  starting,
  error,
  onClose,
  onStart,
}: {
  site: StudioSite;
  target: TargetPublic;
  preserveUsers: boolean;
  setPreserveUsers: (v: boolean) => void;
  keepData: KeepGroupId[];
  setKeepData: (v: KeepGroupId[]) => void;
  starting: boolean;
  error: AppErrorPayload | null;
  onClose: () => void;
  onStart: (keep: KeepGroupId[], scope: PublishScope) => void;
}) {
  const keepId = useId();
  const preview = usePublishPreview(site.id);
  // Everything, every time the dialog opens: a files-only or database-only publish is never remembered.
  const [scope, setScope] = useState<PublishScope>('full');
  const available = preview?.preview?.keepGroups ?? [];
  // Only what this site has, and orders only while the users are kept.
  const keep = allowedKeepData(keepData, available, preserveUsers);
  const pluginVersion = target.lastConnection?.ok ? target.lastConnection.pluginVersion : undefined;
  const withDb = scope !== 'files';
  const keepNow = withDb && receiverCanKeepData(pluginVersion) ? keep : [];
  const replacesUsers = withDb && !preserveUsers;
  // Room on the server for the upload, the unpacked files and the backup, once the preview says how big this publish is.
  const estimate = preview?.preview
    ? (scope !== 'database' ? preview.preview.files.bytes : 0) + (withDb ? preview.preview.database.sqliteBytes : 0)
    : undefined;
  const freeBytes = target.lastConnection?.ok ? target.lastConnection.diskFreeBytes : undefined;
  const space = diskSpaceCheck(freeBytes, estimate);
  // Live data chosen (often remembered from the last publish): wait until the preview says what this site has, so it is never left out by a quick click.
  const waitingForPreview = withDb && keepData.length > 0 && !preview;
  const label = scope === 'files' ? 'Publish files now' : scope === 'database' ? (replacesUsers ? 'Publish database and replace users' : 'Publish database now') : replacesUsers ? 'Publish and replace users' : 'Publish now';
  return (
    <Modal
      title="Publish this site to production?"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={starting} data-close>
            Cancel
          </Button>
          <Button variant={replacesUsers ? 'danger' : 'primary'} onClick={() => onStart(keepNow, scope)} busy={starting} disabled={waitingForPreview}>
            {label}
          </Button>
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
      <PublishScopePicker value={scope} onChange={setScope} pluginVersion={pluginVersion} disabled={starting} />
      {withDb ? (
        <>
          <div className="mt-5 flex items-start gap-6">
            <div className="flex-1">
              <p id={keepId} className="text-body font-semibold text-ink">
                Keep production's user accounts
              </p>
              <p className="mt-1 text-body text-ink-2">Recommended. Production's users and passwords stay as they are, so post authors must already exist there.</p>
            </div>
            <Switch checked={preserveUsers} onChange={setPreserveUsers} labelledBy={keepId} disabled={starting} />
          </div>
          <KeepLiveData
            available={available}
            chosen={keep}
            onChange={setKeepData}
            preserveUsers={preserveUsers}
            pluginVersion={pluginVersion}
            disabled={starting}
          />
          <p className="mt-2 text-caption text-ink-3">Shipcove remembers these switches for {target.name}, so the next publish there starts the same way.</p>
        </>
      ) : null}
      <PublishPreview state={preview} scope={scope} />
      <div className="mt-4 space-y-3">
        {replacesUsers && (
          <Callout tone="danger" title="The live site's users will be replaced.">
            Every user account and password on {target.productionUrl} will be replaced by the ones from your local Studio site. If your local admin password is
            simple, it will become the live admin password.
          </Callout>
        )}
        {space.state === 'low' && estimate !== undefined && space.needBytes !== undefined && (
          <Callout tone="warning" title="The server may not have enough disk space.">
            At the last connection test it had {formatBytes(freeBytes!)} free. This publish is about {formatBytes(estimate)}, and the server needs room for the
            upload, the unpacked files and a backup of the live site: roughly {formatBytes(space.needBytes)}. Free up space on the server first, or the publish may
            stop partway. The live site stays as it is if it does.
          </Callout>
        )}
        {keepNow.length > 0 && (
          <Callout tone="info">
            Kept from the live site: {keepNow.map((g) => KEEP_GROUP_INFO[g].noun).join(', ')}. They keep their IDs, so they match up with posts and products only
            where the Studio site has the same IDs, which is the case when it started as a copy of the live site.
          </Callout>
        )}
        {scope === 'files' ? (
          <Callout tone="warning">
            This replaces the wp-content folders in the package (themes, plugins, uploads and so on) on {target.productionUrl}. The live database (posts, pages,
            comments, users and settings) stays exactly as it is, so a theme or plugin that needs a setting from the Studio site won't get it. The server backs up the
            folders first; you can roll back from History.
          </Callout>
        ) : scope === 'database' ? (
          <Callout tone="warning">
            This replaces the database on {target.productionUrl}; its themes, plugins and uploads stay as they are. If the Studio site uses a plugin or theme the
            live site doesn't have, WordPress turns it off there, and images uploaded only in Studio won't show. The server backs up the database first; you can roll
            back from History.
          </Callout>
        ) : (
          <Callout tone="warning">
            This replaces the database and the wp-content folders in the package (themes, plugins, uploads and so on) on {target.productionUrl}. The server backs up
            production first and only switches over at the end; you can roll back from History.
          </Callout>
        )}
        {error && <ErrorBox error={error} title="Couldn't start publishing" />}
      </div>
    </Modal>
  );
}
