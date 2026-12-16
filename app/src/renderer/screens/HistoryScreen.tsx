import { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, Clock, Copy, RefreshCw, Server, Undo2, Upload } from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { copyText } from '../clipboard';
import { RunPanel } from '../components/RunPanel';
import { Badge, Button, Callout, Card, EmptyState, ErrorBox, IconButton, KeyValue, Modal, PageHeader, PickMenu, Skeleton, Tooltip, type PickItem, type Tone } from '../components/ui';
import { formatLongDateTime } from '../format';
import { isRunActive } from '../state/run';
import { useStore } from '../state/store';
import type { AppErrorPayload, HistoryEntry, JobStatus, TargetPublic } from '../../shared/types';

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
export function canRollback(e: HistoryEntry): boolean {
  return e.status === 'completed' && e.backupAvailable;
}

export function HistoryScreen() {
  const { info, targets, run, dispatchRun, selectedTargetId, setSelectedTargetId, setScreen } = useStore();
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ key: string; targetId: string; entries: HistoryEntry[] | null; error: AppErrorPayload | null } | null>(null);
  const [rollingBack, setRollingBack] = useState<HistoryEntry | null>(null);
  const [startError, setStartError] = useState<AppErrorPayload | null>(null);
  const [starting, setStarting] = useState(false);

  const engineWired = !!info.data?.engine.wired;
  const targetList = targets.data ?? [];
  const target = targetList.find((t) => t.id === selectedTargetId) ?? null;
  const running = isRunActive(run.current);
  const rollbackRun = run.current && run.current.info.kind === 'rollback' ? run.current : null;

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
    rollbackRun?.outcome?.status === 'succeeded' && rollbackRun.info.targetId === selectedTargetId ? (rollbackRun.outcome.deploymentId ?? null) : null;

  const startRollback = async () => {
    if (!target || !rollingBack) return;
    setStarting(true);
    setStartError(null);
    try {
      const started = await call(getApi().startRollback(target.id, rollingBack.id));
      dispatchRun({ type: 'started', info: started, targetLabel: target.productionUrl, rollbackOf: { id: rollingBack.id, createdAt: rollingBack.createdAt } });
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
        {rollbackRun && (
          <RunPanel
            run={rollbackRun}
            layout="inline"
            onAgain={() => {
              const again = entries?.find((e) => e.id === rollbackRun.rollbackOf?.id);
              if (again) openRollback(again);
            }}
          />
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
            {targetList.length ? 'Choose a Plesk target to view its publish and rollback history.' : 'Add a Plesk target first. Its publish and rollback history will show up here.'}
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
              ['Job', `${rollingBack.kind === 'deploy' ? 'Publish' : 'Rollback'} on ${formatLongDateTime(rollingBack.createdAt).replace(' · ', ', ')}`],
              ['Job ID', <span key="b" className="font-mono text-small">{rollingBack.id}</span>],
            ]}
          />
          <div className="mt-4 space-y-3">
            <Callout tone="warning">
              The site goes back to how it was just before this job. Anything published after it, and changes made on the live site since, are discarded. The server
              backs up the current state first, so the rollback can be undone too.
            </Callout>
            {startError && <ErrorBox error={startError} title="Couldn't start the rollback" />}
          </div>
        </Modal>
      )}
    </div>
  );
}

function TargetPicker({ items, target, onPick, disabled }: { items: PickItem[]; target: TargetPublic | null; onPick: (id: string) => void; disabled: boolean }) {
  return (
    <PickMenu
      label="Plesk targets"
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
              <span className="sr-only">Plesk target: </span>
              <span className="font-semibold">{target.name}</span> · {target.productionUrl}
            </span>
          ) : (
            <span className="font-medium">Select a Plesk target</span>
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
      <span className="flex h-[52px] w-[52px] items-center justify-center rounded-xl bg-surface-2 text-ink-2" aria-hidden="true">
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
}: {
  entry: HistoryEntry;
  first: boolean;
  last: boolean;
  fresh: boolean;
  running: boolean;
  onRollBack: () => void;
}) {
  const tone = STATUS_TONE[e.status];
  const allowed = canRollback(e);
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
              Publish
              {e.sourceUrl && (
                <>
                  {' '}from <span className="text-primary">{e.sourceUrl}</span>
                </>
              )}
            </span>
          ) : (
            <span className="truncate">
              Rollback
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
        <Tooltip tip={allowed ? null : CANT_ROLL_BACK} align="end">
          <Button onClick={onRollBack} disabled={!allowed || running} className="ml-1" title={allowed ? 'Restore the site as it was just before this job' : undefined}>
            Roll back
          </Button>
        </Tooltip>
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
      <p role="status" className="flex items-center justify-center gap-2 border-t border-line py-3.5 text-body text-ink-2">
        <RefreshCw size={16} className="animate-spin text-ink-3 motion-reduce:animate-none" aria-hidden="true" /> Loading history from the server…
      </p>
    </Card>
  );
}
