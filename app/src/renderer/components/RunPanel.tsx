import { useEffect, useRef, useState } from 'react';
import { call, errorPayload, getApi } from '../api';
import { formatBytes, formatDateTime, formatTime, percent } from '../format';
import { labelFor, type RunView, type StepView } from '../state/run';
import { useStore } from '../state/store';
import { Badge, Button, ErrorBox } from './ui';
import type { AppErrorPayload, LogLevel } from '../../shared/types';

const LEVEL_CLASS: Record<LogLevel, string> = {
  debug: 'text-slate-500',
  info: 'text-slate-200',
  warn: 'text-amber-300',
  error: 'text-red-300',
};

/** Live view of a publish or rollback: steps, progress, log and how it ended. */
export function RunPanel({ run }: { run: RunView }) {
  const { dispatchRun, refreshTargets } = useStore();
  const [cancelError, setCancelError] = useState<AppErrorPayload | null>(null);
  const [showDebug, setShowDebug] = useState(false);
  const active = !run.outcome;
  const title = run.info.kind === 'deploy' ? 'Publishing' : 'Rolling back';

  useEffect(() => {
    if (run.outcome) void refreshTargets();
  }, [run.outcome, refreshTargets]);

  const cancel = async () => {
    setCancelError(null);
    dispatchRun({ type: 'cancel-requested' });
    try {
      await call(getApi().cancelRun(run.info.runId));
    } catch (e) {
      setCancelError(errorPayload(e));
    }
  };

  return (
    <section aria-live="polite" className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">
            {title}
            {run.sourceLabel ? ` ${run.sourceLabel}` : ''} → {run.targetLabel}
          </h2>
          <p className="text-xs text-slate-500">Started {formatDateTime(run.info.startedAt)}</p>
        </div>
        <div className="flex items-center gap-2">
          <OutcomeBadge run={run} />
          {active ? (
            <Button variant="secondary" onClick={() => void cancel()} disabled={run.cancelRequested}>
              {run.cancelRequested ? 'Cancelling…' : 'Cancel'}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => dispatchRun({ type: 'dismissed' })}>
              Close
            </Button>
          )}
        </div>
      </header>

      <div className="grid gap-6 p-5 lg:grid-cols-[260px_1fr]">
        <ol className="space-y-2">
          {run.steps.map((s) => (
            <StepRow key={s.id} step={s} progress={run.progress?.step === s.id ? run.progress : undefined} />
          ))}
        </ol>

        <div className="min-w-0 space-y-4">
          {run.outcome?.status === 'succeeded' && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="font-medium">
                {run.info.kind === 'deploy' ? 'The server confirmed the site was published.' : 'The server confirmed the rollback.'}
              </p>
              <p className="mt-1 text-emerald-800">
                {run.outcome.deploymentId && <>Deployment {run.outcome.deploymentId}. </>}
                {run.outcome.backupId && <>Production backup {run.outcome.backupId} was taken first. </>}
                Finished {formatDateTime(run.outcome.finishedAt)}.
              </p>
            </div>
          )}
          {run.outcome?.status === 'failed' && (
            <ErrorBox error={run.outcome.error} title={run.info.kind === 'deploy' ? 'Publishing failed' : 'Rollback failed'} />
          )}
          {run.outcome?.status === 'cancelled' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              Cancelled. Check the log for the last step that finished before the cancel.
            </div>
          )}
          {cancelError && <ErrorBox error={cancelError} title="Couldn't cancel" />}
          {run.errors.length > 0 && !run.outcome && (
            <div className="space-y-2">
              {run.errors.map((e, i) => (
                <ErrorBox key={i} error={e} />
              ))}
            </div>
          )}
          <LogPane run={run} showDebug={showDebug} onToggleDebug={() => setShowDebug((v) => !v)} />
        </div>
      </div>
    </section>
  );
}

function OutcomeBadge({ run }: { run: RunView }) {
  if (!run.outcome) return <Badge tone="info">running</Badge>;
  if (run.outcome.status === 'succeeded') return <Badge tone="good">succeeded</Badge>;
  if (run.outcome.status === 'cancelled') return <Badge>cancelled</Badge>;
  return <Badge tone="bad">failed</Badge>;
}

function StepRow({ step, progress }: { step: StepView; progress?: RunView['progress'] }) {
  const pct = progress ? percent(progress.current, progress.total) : null;
  return (
    <li className="flex gap-3">
      <StepIcon status={step.status} />
      <div className="min-w-0 flex-1">
        <p className={`text-sm ${step.status === 'pending' || step.status === 'skipped' ? 'text-slate-400' : 'text-slate-900'}`}>
          {step.label || labelFor(step.id)}
        </p>
        {step.message && <p className="truncate text-xs text-slate-500" title={step.message}>{step.message}</p>}
        {progress && step.status === 'running' && (
          <div className="mt-1">
            <div
              className="h-1.5 overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct ?? undefined}
            >
              <div className={`h-full bg-blue-600 transition-all ${pct === null ? 'w-1/3 animate-pulse' : ''}`} style={pct === null ? undefined : { width: `${pct}%` }} />
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {progress.unit === 'bytes'
                ? `${formatBytes(progress.current)} of ${formatBytes(progress.total)}`
                : `${progress.current.toLocaleString()} of ${progress.total.toLocaleString()}${progress.unit ? ` ${progress.unit}` : ''}`}
              {pct !== null ? ` · ${pct}%` : ''}
            </p>
          </div>
        )}
      </div>
    </li>
  );
}

function StepIcon({ status }: { status: StepView['status'] }) {
  const base = 'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold';
  switch (status) {
    case 'done':
      return <span className={`${base} bg-emerald-600 text-white`} aria-label="done">✓</span>;
    case 'failed':
      return <span className={`${base} bg-red-600 text-white`} aria-label="failed">!</span>;
    case 'running':
      return (
        <span className={`${base} border-2 border-blue-600`} aria-label="running">
          <span className="h-2 w-2 animate-pulse rounded-full bg-blue-600" />
        </span>
      );
    case 'skipped':
      return <span className={`${base} border border-slate-300 text-slate-400`} aria-label="skipped">–</span>;
    default:
      return <span className={`${base} border border-slate-300`} aria-label="pending" />;
  }
}

function LogPane({ run, showDebug, onToggleDebug }: { run: RunView; showDebug: boolean; onToggleDebug: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const lines = showDebug ? run.logs : run.logs.filter((l) => l.level !== 'debug');

  useEffect(() => {
    if (follow && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines.length, follow]);

  const copy = () => {
    const text = run.logs.map((l) => `${l.at} [${l.level}] ${l.message}`).join('\n');
    void navigator.clipboard?.writeText(text);
  };

  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Log</p>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={showDebug} onChange={onToggleDebug} /> Debug
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={follow} onChange={() => setFollow((v) => !v)} /> Follow
          </label>
          <button type="button" className="hover:text-slate-900" onClick={copy}>
            Copy
          </button>
        </div>
      </div>
      <div ref={ref} className="h-72 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-xs leading-5" tabIndex={0} aria-label="Deployment log">
        {lines.length === 0 ? (
          <p className="text-slate-500">{run.outcome ? 'The engine sent no log lines.' : 'Waiting for the engine…'}</p>
        ) : (
          lines.map((l) => (
            <div key={l.seq} className={`whitespace-pre-wrap break-all ${LEVEL_CLASS[l.level]}`}>
              <span className="select-none text-slate-500">{formatTime(l.at)} </span>
              {l.message}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
