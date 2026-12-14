import { useEffect, useState } from 'react';
import { call, errorPayload, getApi } from '../api';
import { EngineBanner } from '../components/EngineBanner';
import { RunPanel } from '../components/RunPanel';
import { Badge, Button, EmptyState, ErrorBox, KeyValue, Modal, PageHeader, Select, Spinner } from '../components/ui';
import { formatDateTime } from '../format';
import { isRunActive } from '../state/run';
import { useStore } from '../state/store';
import type { AppErrorPayload, HistoryEntry } from '../../shared/types';

const STATUS_TONE = {
  completed: 'good',
  failed: 'bad',
  applying: 'info',
  uploading: 'info',
  uploaded: 'info',
  ready: 'info',
  cancelled: 'neutral',
} as const;

/** PROTOCOL.md 3.8: only a completed job whose backup still exists can be rolled back. */
export function canRollback(e: HistoryEntry): boolean {
  return e.status === 'completed' && e.backupAvailable;
}

export function HistoryScreen() {
  const { info, targets, run, dispatchRun, selectedTargetId, setSelectedTargetId } = useStore();
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ key: string; targetId: string; entries: HistoryEntry[] | null; error: AppErrorPayload | null } | null>(null);
  const [rollingBack, setRollingBack] = useState<HistoryEntry | null>(null);
  const [startError, setStartError] = useState<AppErrorPayload | null>(null);
  const [starting, setStarting] = useState(false);

  const engineWired = !!info.data?.engine.wired;
  const target = (targets.data ?? []).find((t) => t.id === selectedTargetId) ?? null;
  const running = isRunActive(run.current);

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

  const startRollback = async () => {
    if (!target || !rollingBack) return;
    setStarting(true);
    setStartError(null);
    try {
      const started = await call(getApi().startRollback(target.id, rollingBack.id));
      dispatchRun({ type: 'started', info: started, targetLabel: target.productionUrl });
      setRollingBack(null);
    } catch (e) {
      setStartError(errorPayload(e));
    } finally {
      setStarting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="History"
        description="Jobs the receiver plugin has recorded on each target, newest first. By default the server keeps only the 3 most recent backups, so only recent jobs can be rolled back."
        actions={
          <Button onClick={load} busy={loading} disabled={!selectedTargetId || !engineWired}>
            Refresh
          </Button>
        }
      />
      <div className="space-y-6">
        <EngineBanner />
        <div className="max-w-md">
          <Select
            label="Plesk target"
            value={selectedTargetId}
            onChange={setSelectedTargetId}
            placeholder={(targets.data ?? []).length ? 'Choose a target' : 'No targets saved'}
            options={(targets.data ?? []).map((t) => ({ value: t.id, label: `${t.name} (${t.productionUrl})` }))}
          />
        </div>

        {run.current && run.current.info.kind === 'rollback' && <RunPanel run={run.current} />}

        {error && <ErrorBox error={error} title="Couldn't load history" />}
        {!selectedTargetId ? (
          <EmptyState title="Pick a target to see its deployments" />
        ) : !engineWired ? null : loading && !entries ? (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Spinner /> Loading history from the server…
          </div>
        ) : entries && entries.length === 0 ? (
          <EmptyState title="No deployments yet">Deployments to {target?.productionUrl} will show up here.</EmptyState>
        ) : entries ? (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium">When</th>
                  <th className="px-4 py-2 font-medium">What</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium">Backup</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">{formatDateTime(e.createdAt)}</td>
                    <td className="px-4 py-3">
                      <p className="text-slate-900">
                        {e.kind === 'deploy' ? `Publish${e.sourceUrl ? ` from ${e.sourceUrl}` : ''}` : `Rollback${e.rollbackOf ? ` of ${e.rollbackOf}` : ''}`}
                      </p>
                      <p className="font-mono text-xs text-slate-400">{e.id}</p>
                      {e.rolledBackBy && <p className="text-xs text-slate-500">Rolled back by {e.rolledBackBy}</p>}
                      {e.error && (
                        <p className="text-xs text-red-600">
                          {e.error}
                          {e.status === 'failed' && e.reverted ? ' Production was restored.' : ''}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={STATUS_TONE[e.status]}>{e.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">{e.backupAvailable ? 'kept' : '–'}</td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        onClick={() => setRollingBack(e)}
                        disabled={!canRollback(e) || running}
                        title={canRollback(e) ? 'Restore the site as it was just before this job' : 'Only completed jobs whose backup is still on the server can be rolled back'}
                      >
                        Roll back
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {rollingBack && target && (
        <Modal
          title="Roll back production?"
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
              ['Site', <span key="u" className="font-medium text-blue-700">{target.productionUrl}</span>],
              ['Job', `${rollingBack.kind === 'deploy' ? 'Publish' : 'Rollback'} on ${formatDateTime(rollingBack.createdAt)}`],
              ['Job ID', <span key="b" className="font-mono text-xs">{rollingBack.id}</span>],
            ]}
          />
          <p className="mt-4 rounded-md bg-amber-50 p-3 text-amber-900">
            The site goes back to how it was just before this job. Anything published after it, and changes made on the live site since, are discarded.
            The server backs up the current state first, so the rollback can be undone too.
          </p>
          {startError && (
            <div className="mt-4">
              <ErrorBox error={startError} title="Couldn't start the rollback" />
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
