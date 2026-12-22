import { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, Clock, Copy, Play, RefreshCw, Server, Undo2, Upload, X } from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { copyText } from '../clipboard';
import { RunPanel } from '../components/RunPanel';
import { Badge, Button, Callout, Card, EmptyState, ErrorBox, IconButton, KeyValue, LoadingStatus, Modal, PageHeader, PickMenu, Skeleton, Tooltip, type PickItem, type Tone } from '../components/ui';
import { formatLongDateTime } from '../format';
import { isRunActive } from '../state/run';
import { useStore } from '../state/store';
import { canCancelJob, canResumeJob, OPEN_JOB_STATUSES, type AppErrorPayload, type HistoryEntry, type JobStatus, type PublishScope, type TargetPublic } from '../../shared/types';

const STATUS_TONE: Record<JobStatus, Tone> = {
  completed: 'good',
  failed: 'bad',
  applying: 'info',
  uploading: 'info',
  uploaded: 'info',
  ready: 'info',
  cancelled: 'neutral',
};

const DOT: Record<Tone, string> = {
  good: 'bg-success',
  bad: 'bg-danger',
  info: 'bg-info',
  warn: 'bg-warning',
  neutral: 'bg-ink-4',
};

const CANT_ROLL_BACK = 'Only completed jobs whose backup is still on the server can be rolled back';

/** PROTOCOL.md 3.8: only a completed job whose backup still exists can be rolled back. */
/** Shown after "Publish" or "Rollback" when a job replaced only part of the site. */
const SCOPE_NOTE: Record<PublishScope, string> = { full: '', files: ' (files only)', database: ' (database only)' };

export function canRollback(e: HistoryEntry): boolean {
  return e.status === 'completed' && e.backupAvailable;
}

/** A job that has not ended. While one exists the server refuses every new publish and rollback. */
export function isOpenJob(e: HistoryEntry): boolean {
  return OPEN_JOB_STATUSES.includes(e.status);
}

const CANT_RESUME = "This upload didn't finish, so there is nothing to apply yet. Cancel it and publish again.";

export function HistoryScreen() {
  const { info, targets, run, dispatchRun, selectedTargetId, setSelectedTargetId, setScreen } = useStore();
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ key: string; targetId: string; entries: HistoryEntry[] | null; error: AppErrorPayload | null } | null>(null);
  const [rollingBack, setRollingBack] = useState<HistoryEntry | null>(null);
  const [startError, setStartError] = useState<AppErrorPayload | null>(null);
  const [starting, setStarting] = useState(false);
  const [finishing, setFinishing] = useState<HistoryEntry | null>(null);
  const [cancelling, setCancelling] = useState<HistoryEntry | null>(null);

  const engineWired = !!info.data?.engine.wired;
  const targetList = targets.data ?? [];
  const target = targetList.find((t) => t.id === selectedTargetId) ?? null;
  const running = isRunActive(run.current);
  // History shows rollbacks, and runs that finish a job left unfinished; a new publish has the Publish screen.
  const historyRun = run.current && (run.current.info.kind === 'rollback' || run.current.info.resumes) ? run.current : null;

  // Reload when the target changes, on Refresh, and when a run on this target ends.
  const runEndedHere = run.current?.outcome && run.current.info.targetId === selectedTargetId ? run.current.outcome.finishedAt : '';
  const key = selectedTargetId && engineWired ? `${selectedTargetId}|${reload}|${runEndedHere}` : null;

  useEffect(() => {
    if (!key || !selectedTargetId) return;
    let cancelled = false;
    call(getApi().listHistory(selectedTargetId)).then(
      (entries) => !cancelled && setResult({ key, targetId: selectedTargetId, entries, error: null }),
      (e) => !cancelled && setResult({ key, targetId: selectedTargetId, entries: null, error: errorPayload(e) }),
    );
    return () => {
      cancelled = true;
    };
  }, [key, selectedTargetId]);

  const loading = !!key && result?.key !== key;
  // While reloading the same target, keep showing what we had.
  const shown = result && result.targetId === selectedTargetId ? result : null;
  const entries = shown?.entries ?? null;
  const error = shown && !loading ? shown.error : null;
  const load = () => setReload((n) => n + 1);

  // The job a just-finished rollback created gets a highlight.
  const fresh =
    historyRun?.outcome?.status === 'succeeded' && historyRun.info.targetId === selectedTargetId ? (historyRun.outcome.deploymentId ?? null) : null;
  const unfinished = !running && entries ? (entries.find(isOpenJob) ?? null) : null;

  const startRollback = async () => {
    if (!target || !rollingBack) return;
    setStarting(true);
    setStartError(null);
    try {
      const started = await call(getApi().startRollback(target.id, rollingBack.id));
      // Rolling back a files-only publish puts back only the files: no database steps.
      const info = rollingBack.scope ? { ...started, scope: rollingBack.scope } : started;
      dispatchRun({ type: 'started', info, targetLabel: target.productionUrl, rollbackOf: { id: rollingBack.id, createdAt: rollingBack.createdAt } });
      setRollingBack(null);
    } catch (e) {
      setStartError(errorPayload(e));
    } finally {
      setStarting(false);
    }
  };

  const openRollback = (e: HistoryEntry) => {
    setStartError(null);
    setRollingBack(e);
  };

  const startResume = async () => {
    if (!target || !finishing) return;
    setStarting(true);
    setStartError(null);
    try {
      const started = await call(getApi().resumeJob(target.id, finishing.id, finishing.kind));
      const rollbackOf = finishing.kind === 'rollback' && finishing.rollbackOf ? rollbackTarget(entries, finishing.rollbackOf) : undefined;
      dispatchRun({
        type: 'started',
        info: finishing.scope ? { ...started, scope: finishing.scope } : started,
        targetLabel: target.productionUrl,
        ...(rollbackOf ? { rollbackOf } : {}),
      });
      setFinishing(null);
    } catch (e) {
      setStartError(errorPayload(e));
    } finally {
      setStarting(false);
    }
  };

  const cancelJob = async () => {
    if (!target || !cancelling) return;
    setStarting(true);
    setStartError(null);
    try {
      await call(getApi().cancelJob(target.id, cancelling.id));
      setCancelling(null);
      load();
    } catch (e) {
      setStartError(errorPayload(e));
    } finally {
      setStarting(false);
    }
  };

  const openFinish = (e: HistoryEntry) => {
    setStartError(null);
    setFinishing(e);
  };

  const openCancel = (e: HistoryEntry) => {
    setStartError(null);
    setCancelling(e);
  };

  const items: PickItem[] = targetList.map((t) => ({ id: t.id, title: t.name, subtitle: t.productionUrl, name: `${t.name} (${t.productionUrl})` }));

  return (
    <div>
      <PageHeader
        title="History"
        description="Jobs the receiver plugin has recorded on each target, newest first. By default the server keeps only the 3 most recent backups, so only recent jobs can be rolled back."
        actions={
          target && (
            <>
              <TargetPicker items={items} target={target} onPick={setSelectedTargetId} disabled={running} />
              <Button icon={RefreshCw} onClick={load} busy={loading} disabled={!engineWired || running}>
                Refresh
              </Button>
            </>
          )
        }
      />
      <div className="space-y-4">
        {historyRun && (
          <RunPanel
            run={historyRun}
            layout="inline"
            onAgain={() => {
              if (historyRun.info.resumes) {
                const again = entries?.find((e) => e.id === historyRun.info.resumes);
                if (again && canResumeJob(again.status)) openFinish(again);
                else load();
                return;
              }
              const again = entries?.find((e) => e.id === historyRun.rollbackOf?.id);
              if (again) openRollback(again);
            }}
          />
        )}

        {unfinished && (
          <Callout tone="warning" title={`A ${unfinished.kind === 'deploy' ? 'publish' : 'rollback'} on this site hasn't finished`}>
            Until it is finished or cancelled, the server turns down every new publish and rollback.{' '}
            {!canResumeJob(unfinished.status)
              ? 'Its upload never finished, so cancel it and publish again.'
              : canCancelJob(unfinished.status)
                ? 'Resume finishes it, or Cancel job removes it without changing the live site.'
                : 'Resume finishes it from the step where it stopped.'}
          </Callout>
        )}

        {error && <ErrorBox error={error} title="Couldn't load history" />}
        {!target ? (
          <EmptyState
            square
            icon={Server}
            title="Pick a target to see its deployments"
            actions={
              targetList.length ? (
                <TargetPicker items={items} target={null} onPick={setSelectedTargetId} disabled={running} />
              ) : (
                <Button variant="primary" iconRight={ArrowRight} onClick={() => setScreen('targets')}>
                  Add a target
                </Button>
              )
            }
          >
            {targetList.length ? 'Choose a target host to view its publish and rollback history.' : 'Add a target host first. Its publish and rollback history will show up here.'}
          </EmptyState>
        ) : !engineWired ? (
          <EmptyState square icon={Clock} title="History isn't available">
            This build can't reach the server without the deployment engine.
          </EmptyState>
        ) : loading && !entries ? (
          <LoadingHistory />
        ) : entries && entries.length === 0 ? (
          <NoDeployments target={target} onPublish={() => setScreen('publish')} />
        ) : entries ? (
          <Card as="div" className="overflow-hidden">
            <ol aria-label={`Jobs on ${target.productionUrl}`}>
              {entries.map((e, i) => (
                <JobRow
                  key={e.id}
                  entry={e}
                  first={i === 0}
                  last={i === entries.length - 1}
                  fresh={e.id === fresh}
                  running={running}
                  onRollBack={() => openRollback(e)}
                  onResume={() => openFinish(e)}
                  onCancelJob={() => openCancel(e)}
                />
              ))}
            </ol>
          </Card>
        ) : null}
      </div>

      {rollingBack && target && (
        <Modal
          title="Roll back production?"
          closeButton
          onClose={() => !starting && setRollingBack(null)}
          footer={
            <>
              <Button onClick={() => setRollingBack(null)} disabled={starting} data-close>
                Cancel
              </Button>
              <Button variant="danger" onClick={() => void startRollback()} busy={starting}>
                Roll back now
              </Button>
            </>
          }
        >
          <KeyValue
            items={[
              ['Site', <span key="u" className="text-primary">{target.productionUrl}</span>],
              ['Job', `${rollingBack.kind === 'deploy' ? 'Publish' : 'Rollback'}${SCOPE_NOTE[rollingBack.scope ?? 'full']} on ${formatLongDateTime(rollingBack.createdAt).replace(' · ', ', ')}`],
              ['Job ID', <span key="b" className="font-mono text-small">{rollingBack.id}</span>],
            ]}
          />
          <div className="mt-4 space-y-3">
            <Callout tone="warning">
              {rollingBack.scope === 'files'
                ? "The site's files go back to how they were just before this job; its database isn't changed. Files published after it, and changes made to them on the live site since, are discarded."
                : rollingBack.scope === 'database'
                  ? "The site's database goes back to how it was just before this job; its files aren't changed. Anything published to the database after it, and posts, comments or settings changed on the live site since, are discarded."
                  : 'The site goes back to how it was just before this job. Anything published after it, and changes made on the live site since, are discarded.'}{' '}
              The server backs up the current state first, so the rollback can be undone too.
            </Callout>
            {startError && <ErrorBox error={startError} title="Couldn't start the rollback" />}
          </div>
        </Modal>
      )}

      {finishing && target && (
        <Modal
          title={finishing.kind === 'deploy' ? 'Finish this publish?' : 'Finish this rollback?'}
          closeButton
          onClose={() => !starting && setFinishing(null)}
          footer={
            <>
              <Button onClick={() => setFinishing(null)} disabled={starting} data-close>
                Not now
              </Button>
              <Button variant="primary" icon={Play} onClick={() => void startResume()} busy={starting}>
                Resume now
              </Button>
            </>
          }
        >
          <KeyValue
            items={[
              ['Site', <span key="u" className="text-primary">{target.productionUrl}</span>],
              ['Started', formatLongDateTime(finishing.createdAt).replace(' · ', ', ')],
              ['Job ID', <span key="b" className="font-mono text-small">{finishing.id}</span>],
            ]}
          />
          <div className="mt-4 space-y-3">
            <Callout tone="info">
              {finishing.kind === 'deploy'
                ? 'The server carries on from the step where it stopped, using the package that was already uploaded. When it finishes, the live site shows that publish. Production is backed up before it is replaced, as always.'
                : 'The server carries on from the step where it stopped. When it finishes, the live site is back to how it was before the job being rolled back.'}
            </Callout>
            {startError && <ErrorBox error={startError} title="Couldn't resume it" />}
          </div>
        </Modal>
      )}

      {cancelling && target && (
        <Modal
          title={cancelling.kind === 'deploy' ? 'Cancel this publish?' : 'Cancel this rollback?'}
          closeButton
          onClose={() => !starting && setCancelling(null)}
          footer={
            <>
              <Button onClick={() => setCancelling(null)} disabled={starting} data-close>
                Keep it
              </Button>
              <Button variant="danger" icon={X} onClick={() => void cancelJob()} busy={starting}>
                Cancel job
              </Button>
            </>
          }
        >
          <KeyValue
            items={[
              ['Site', <span key="u" className="text-primary">{target.productionUrl}</span>],
              ['Started', formatLongDateTime(cancelling.createdAt).replace(' · ', ', ')],
              ['Job ID', <span key="b" className="font-mono text-small">{cancelling.id}</span>],
            ]}
          />
          <div className="mt-4 space-y-3">
            <Callout tone="info">
              It hasn't started changing the live site, so the live site stays exactly as it is. The server deletes what was uploaded for this job, and you can
              publish again straight away.
            </Callout>
            {startError && <ErrorBox error={startError} title="Couldn't cancel it" />}
          </div>
        </Modal>
      )}
    </div>
  );
}

/** For the "back to how it was on …" line when a rollback is finished later. */
function rollbackTarget(entries: HistoryEntry[] | null, id: string): { id: string; createdAt: string } | undefined {
  const job = entries?.find((e) => e.id === id);
  return job ? { id: job.id, createdAt: job.createdAt } : undefined;
}

function TargetPicker({ items, target, onPick, disabled }: { items: PickItem[]; target: TargetPublic | null; onPick: (id: string) => void; disabled: boolean }) {
  return (
    <PickMenu
      label="Target hosts"
      items={items}
      selectedId={target?.id ?? null}
      onPick={onPick}
      align={target ? 'end' : 'start'}
      width={320}
      trigger={({ open, toggle, id }) => (
        <button
          type="button"
          onClick={toggle}
          disabled={disabled}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? id : undefined}
          className={`inline-flex h-10 max-w-[300px] items-center gap-2.5 rounded-lg border bg-surface px-3.5 text-body text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:text-ink-4 ${
            target ? 'border-line' : 'border-primary'
          }`}
        >
          <Server size={16} className={target ? 'shrink-0 text-ink-2' : 'shrink-0 text-primary'} aria-hidden="true" />
          {target ? (
            <span className="truncate">
              <span className="sr-only">Target host: </span>
              <span className="font-semibold">{target.name}</span> · {target.productionUrl}
            </span>
          ) : (
            <span className="font-medium">Select a target host</span>
          )}
          <ChevronDown size={16} className={`shrink-0 text-ink-2 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      )}
    />
  );
}

function NoDeployments({ target, onPublish }: { target: TargetPublic; onPublish: () => void }) {
  return (
    <Card className="flex flex-col items-center px-8 py-[68px] text-center">
      <span className="flex h-[52px] w-[52px] items-center justify-center rounded-lg bg-surface-2 text-ink-2" aria-hidden="true">
        <Clock size={24} />
      </span>
      <p className="mt-4 text-h2 font-semibold text-ink">No deployments yet</p>
      <p className="mt-1.5 max-w-md text-body text-ink-2">Deployments to {target.productionUrl} will show up here.</p>
      <div className="mt-6">
        <Button variant="primary" icon={ArrowRight} onClick={onPublish}>
          Go to Publish
        </Button>
      </div>
    </Card>
  );
}

function JobRow({
  entry: e,
  first,
  last,
  fresh,
  running,
  onRollBack,
  onResume,
  onCancelJob,
}: {
  entry: HistoryEntry;
  first: boolean;
  last: boolean;
  fresh: boolean;
  running: boolean;
  onRollBack: () => void;
  onResume: () => void;
  onCancelJob: () => void;
}) {
  const tone = STATUS_TONE[e.status];
  const allowed = canRollback(e);
  const open = isOpenJob(e);
  const resumable = canResumeJob(e.status);
  const [copied, setCopied] = useState(false);
  return (
    <li className={`group relative flex items-center gap-4 border-line py-3 pr-4 pl-10 ${last ? '' : 'border-b'} ${fresh ? 'bg-success-tint' : ''}`}>
      {/* The timeline: a dot per job joined by a thin line. */}
      <span className={`absolute left-[19px] w-px bg-line ${first ? 'top-[22px]' : 'top-0'} ${last ? 'h-[22px]' : 'bottom-0'}`} aria-hidden="true" />
      <span className={`absolute top-[19px] left-4 h-[7px] w-[7px] rounded-full ring-4 ring-surface ${DOT[tone]} ${fresh ? 'ring-success-tint' : ''}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-small text-ink-2">{formatLongDateTime(e.createdAt)}</p>
        <p className="mt-0.5 flex min-w-0 items-center gap-2 text-body font-semibold text-ink">
          {e.kind === 'deploy' ? <Upload size={15} className="shrink-0 text-ink-2" aria-hidden="true" /> : <Undo2 size={15} className="shrink-0 text-ink-2" aria-hidden="true" />}
          {e.kind === 'deploy' ? (
            <span className="truncate">
              Publish{SCOPE_NOTE[e.scope ?? 'full']}
              {e.sourceUrl && (
                <>
                  {' '}from <span className="text-primary">{e.sourceUrl}</span>
                </>
              )}
            </span>
          ) : (
            <span className="truncate">
              Rollback{SCOPE_NOTE[e.scope ?? 'full']}
              {e.rollbackOf && (
                <>
                  {' '}of <span className="font-mono text-small font-medium">{e.rollbackOf}</span>
                </>
              )}
            </span>
          )}
        </p>
        <p className="mt-0.5 flex items-center gap-1 font-mono text-caption text-ink-3">
          {e.id}
          <IconButton
            icon={Copy}
            label={copied ? 'Job ID copied' : 'Copy job ID'}
            size={22}
            onClick={() => {
              void copyText(e.id).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          />
        </p>
        {e.rolledBackBy && (
          <p className="mt-0.5 text-small text-ink-2">
            Rolled back by <span className="font-mono text-caption">{e.rolledBackBy}</span>
          </p>
        )}
        {e.error && (
          <p className="mt-0.5 text-small text-danger-ink">
            {e.error}
            {e.status === 'failed' && e.reverted ? ' Production was restored.' : ''}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Badge tone={tone}>{e.status}</Badge>
        {e.backupAvailable ? (
          <Badge tone="good" outline>
            Backup kept
          </Badge>
        ) : (
          <Badge>No backup</Badge>
        )}
        {open ? (
          <>
            <Tooltip tip={resumable ? null : CANT_RESUME} align="end">
              <Button onClick={onResume} disabled={!resumable || running} className="ml-1" title={resumable ? 'Carry on from where this job stopped' : undefined}>
                Resume
              </Button>
            </Tooltip>
            {canCancelJob(e.status) && (
              <Button variant="ghost" onClick={onCancelJob} disabled={running} title="Remove this job without changing the live site">
                Cancel job
              </Button>
            )}
          </>
        ) : (
          <Tooltip tip={allowed ? null : CANT_ROLL_BACK} align="end">
            <Button onClick={onRollBack} disabled={!allowed || running} className="ml-1" title={allowed ? 'Restore the site as it was just before this job' : undefined}>
              Roll back
            </Button>
          </Tooltip>
        )}
      </div>
    </li>
  );
}

function LoadingHistory() {
  return (
    <Card as="div" className="overflow-hidden">
      <ul aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <li key={i} className="flex items-center gap-4 border-b border-line py-4 pr-4 pl-10 last:border-b-0">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-2.5 w-28" />
              <Skeleton className="h-3 w-56" />
              <Skeleton className="h-2.5 w-44" />
            </div>
            <Skeleton className="h-9 w-24 rounded-lg" />
          </li>
        ))}
      </ul>
      <LoadingStatus>Loading history from the server…</LoadingStatus>
    </Card>
  );
}
