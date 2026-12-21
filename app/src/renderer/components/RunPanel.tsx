import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Copy,
  Download,
  ExternalLink,
  List,
  Minus,
  Rocket,
  Search,
  ShieldCheck,
  Square,
  Terminal,
  Undo2,
  X,
} from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { copyText } from '../clipboard';
import { formatBytes, formatClock, formatDuration, formatElapsed, formatShortDateTime, formatTime, hostOf } from '../format';
import { labelFor, liveSiteChanged, overallProgress, PHASE_LABELS, phaseOf, type LogLine, type RunView, type StepView } from '../state/run';
import { useStore } from '../state/store';
import { Badge, Button, Card, CodeChip, CopyField, ErrorBox, FixLink, IconButton, IconTile, Modal, Switch } from './ui';
import { troubleshootingUrl } from '../../shared/troubleshooting';
import type { AppErrorPayload } from '../../shared/types';

/** Ticks once a second while `active`, for the elapsed clock. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function openExternal(url: string) {
  // Main opens https links in the default browser (see main/security.ts).
  window.open(url, '_blank', 'noopener');
}

/**
 * A publish or rollback, from start to finish: header, progress and steps while
 * it runs, then what happened and what to do next.
 *
 * `layout="page"` is the Publish screen's full-width view. `layout="inline"` is
 * the single card History shows above its job list.
 */
export function RunPanel({ run, layout = 'page', onAgain }: { run: RunView; layout?: 'page' | 'inline'; onAgain?: () => void }) {
  const { dispatchRun, refreshTargets } = useStore();
  const [cancelError, setCancelError] = useState<AppErrorPayload | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const active = !run.outcome;
  const now = useNow(active);

  useEffect(() => {
    if (run.outcome) void refreshTargets();
  }, [run.outcome, refreshTargets]);

  const cancel = async () => {
    setConfirmCancel(false);
    setCancelError(null);
    dispatchRun({ type: 'cancel-requested' });
    try {
      await call(getApi().cancelRun(run.info.runId));
    } catch (e) {
      setCancelError(errorPayload(e));
    }
  };

  const header = <RunHeader run={run} now={now} onCancel={() => setConfirmCancel(true)} inline={layout === 'inline'} />;
  const progress = overallProgress(run);

  const body = active ? (
    <ProgressBlock run={run} compact={logOpen || layout === 'inline'} dense={logOpen} />
  ) : (
    <ResultBlock
      run={run}
      onAgain={() => {
        dispatchRun({ type: 'dismissed' });
        onAgain?.();
      }}
      onDone={() => dispatchRun({ type: 'dismissed' })}
      onOpenLog={() => setLogOpen(true)}
    />
  );

  return (
    <div className="space-y-3" aria-live="polite">
      {layout === 'page' ? (
        <>
          {header}
          {!active && (
            <StepsSummary run={run} done={progress.done} total={progress.total} open={stepsOpen} onToggle={() => setStepsOpen((v) => !v)} />
          )}
          <Card className={active ? (logOpen ? 'px-4 py-3' : 'px-6 py-5') : 'p-6'}>{body}</Card>
        </>
      ) : (
        <Card>
          {active && <div className="border-b border-line px-4 py-3">{header}</div>}
          <div className={active ? 'px-4 py-4' : 'p-6'}>{body}</div>
        </Card>
      )}
      {cancelError && <ErrorBox error={cancelError} title="Couldn't stop it" />}
      {active && run.errors.length > 0 && (
        <div className="space-y-2">
          {run.errors.map((e, i) => (
            <ErrorBox key={i} error={e} />
          ))}
        </div>
      )}
      {(active || logOpen) && <LogDrawer run={run} open={logOpen} onToggle={() => setLogOpen((v) => !v)} />}
      {confirmCancel && (
        <Modal
          title={run.info.kind === 'deploy' ? 'Stop publishing?' : 'Stop the rollback?'}
          icon={{ icon: Square, tone: 'bad' }}
          onClose={() => setConfirmCancel(false)}
          width="max-w-[480px]"
          footer={
            <>
              <Button onClick={() => setConfirmCancel(false)} data-close>
                {run.info.kind === 'deploy' ? 'Keep publishing' : 'Keep rolling back'}
              </Button>
              <Button variant="danger" onClick={() => void cancel()}>
                {run.info.kind === 'deploy' ? 'Stop publishing' : 'Stop the rollback'}
              </Button>
            </>
          }
        >
          <p>
            Shipcove stops after the current step.{' '}
            {run.info.resumes
              ? 'The job stays unfinished on the server, and you can finish or cancel it later from History.'
              : liveSiteChanged(run)
              ? 'Production has already been switched over, so stopping now only skips what is left.'
              : 'The live site is only switched over at the very end, so it stays as it is.'}
          </p>
        </Modal>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ header */

function OutcomeBadge({ run }: { run: RunView }) {
  if (!run.outcome) return <Badge tone="primary" dot>{run.cancelRequested ? 'stopping' : 'running'}</Badge>;
  if (run.outcome.status === 'succeeded')
    return (
      <Badge tone="good" dot>
        {run.info.kind === 'deploy' ? 'Published' : 'Rolled back'}
      </Badge>
    );
  if (run.outcome.status === 'cancelled')
    return (
      <Badge dot>
        Cancelled
      </Badge>
    );
  return (
    <Badge tone="bad" dot>
      Failed
    </Badge>
  );
}

function RunHeader({ run, now, onCancel, inline }: { run: RunView; now: number; onCancel: () => void; inline: boolean }) {
  const active = !run.outcome;
  const deploy = run.info.kind === 'deploy';
  const started = new Date(run.info.startedAt).getTime();
  const title = (
    <h2 className={`min-w-0 truncate font-semibold text-ink ${inline ? 'text-[16px] leading-6' : 'text-[15px] leading-5'}`}>
      {run.info.resumes ? `Finishing the ${deploy ? 'publish' : 'rollback'} on ` : deploy ? `Publishing ${run.sourceLabel ?? 'your site'} → ` : 'Rolling back '}
      <a
        href={run.targetLabel}
        onClick={(e) => {
          e.preventDefault();
          openExternal(run.targetLabel);
        }}
        className="text-primary hover:underline"
      >
        {run.targetLabel}
      </a>
    </h2>
  );
  const right = active ? (
    <>
      <p className="text-body text-ink-2">
        Started {formatClock(run.info.startedAt)} · {formatElapsed(now - started)} elapsed
      </p>
      <Button onClick={onCancel} disabled={run.cancelRequested} busy={run.cancelRequested}>
        {run.cancelRequested ? 'Stopping…' : 'Cancel'}
      </Button>
    </>
  ) : (
    <p className="text-body text-ink-2">Finished at {formatClock(run.outcome!.finishedAt)}</p>
  );

  if (inline) {
    return (
      <div className="flex min-h-9 items-center gap-3">
        <IconTile icon={deploy ? Rocket : Undo2} tone="primary" size={32} />
        {title}
        <OutcomeBadge run={run} />
        <div className="ml-auto flex items-center gap-3">{active && right}</div>
      </div>
    );
  }
  return (
    <Card className="flex min-h-12 items-center gap-3 rounded-lg py-1.5 pr-1.5 pl-3">
      <IconTile icon={deploy ? Rocket : Undo2} tone="primary" size={28} className="rounded-md" />
      {title}
      <OutcomeBadge run={run} />
      <div className="ml-auto flex items-center gap-3 pr-1.5">{right}</div>
    </Card>
  );
}

/* ------------------------------------------------------------------ progress */

function progressText(p: NonNullable<RunView['progress']>): string {
  if (p.unit === 'bytes') return `${formatBytes(p.current)} of ${formatBytes(p.total)}`;
  if (p.total === 1 && p.current <= 1) return `${Math.round(p.current * 100)}%`;
  return `${p.current.toLocaleString()} of ${p.total.toLocaleString()}${p.unit ? ` ${p.unit}` : ''}`;
}

function currentStepText(run: RunView): string {
  const running = run.steps.find((s) => s.status === 'running');
  if (!running) return run.cancelRequested ? 'Stopping after this step…' : 'Starting…';
  const base = running.message ?? running.label;
  if (run.progress?.step === running.id) return `${base} · ${progressText(run.progress)}`;
  return base;
}

function ProgressBlock({ run, compact, dense }: { run: RunView; compact: boolean; dense: boolean }) {
  const { done, total, percent } = overallProgress(run);
  return (
    <div>
      <div className={`flex items-center gap-4 ${compact ? '' : 'items-end'}`}>
        <p className={`font-semibold tracking-tight text-ink tabular-nums ${compact ? 'text-[30px] leading-9' : 'text-[36px] leading-[44px]'}`}>
          {percent}
          <span className="font-normal text-ink-3">%</span>
        </p>
        <div className="min-w-0 flex-1">
          {!compact && <p className="text-caption font-medium text-ink-3 uppercase">Current step</p>}
          <p className="truncate text-body font-semibold text-primary-ink">{currentStepText(run)}</p>
        </div>
        <p className="shrink-0 text-small text-ink-2">
          {done} of {total} steps complete
        </p>
      </div>
      <div
        className={`overflow-hidden rounded-full bg-surface-2 ${compact ? 'mt-2 h-1.5' : 'mt-3 h-1.5'}`}
        role="progressbar"
        aria-label="Overall progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${percent}%` }} />
      </div>
      <Stepper run={run} compact={dense} cozy={compact} className={compact ? 'mt-2' : 'mt-4 border-t border-line pt-3'} />
    </div>
  );
}

function Stepper({ run, compact, cozy = false, className = '' }: { run: RunView; compact: boolean; cozy?: boolean; className?: string }) {
  const groups: Array<{ phase: keyof typeof PHASE_LABELS; steps: StepView[] }> = [];
  for (const s of run.steps) {
    const phase = phaseOf(run.info.kind, s.id);
    const last = groups[groups.length - 1];
    if (last && last.phase === phase) last.steps.push(s);
    else groups.push({ phase, steps: [s] });
  }
  return (
    <div className={className}>
      {groups.map((g, i) => (
        <div key={`${g.phase}-${i}`} className={i > 0 ? (compact ? 'mt-0.5' : 'mt-2') : ''}>
          <p className={`px-2 text-caption font-medium text-ink-3 uppercase ${compact ? '' : 'mb-0.5 py-1'}`}>{PHASE_LABELS[g.phase]}</p>
          <ol>
            {g.steps.map((s) => (
              <StepRow key={s.id} step={s} progress={run.progress?.step === s.id ? run.progress : undefined} compact={compact} cozy={cozy} />
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

function StepRow({ step, progress, compact, cozy }: { step: StepView; progress?: RunView['progress']; compact: boolean; cozy: boolean }) {
  const running = step.status === 'running';
  const detail = running && progress ? [step.message, progressText(progress)].filter(Boolean).join(' · ') : step.message;
  const labelCls =
    step.status === 'done'
      ? 'font-semibold text-ink'
      : running
        ? 'font-semibold text-primary-ink'
        : step.status === 'failed'
          ? 'font-semibold text-danger-ink'
          : 'text-ink-2';
  return (
    <li className={`flex items-center gap-2 rounded-md px-2 ${compact ? 'min-h-[18px]' : cozy ? 'min-h-6' : 'min-h-8'} ${running ? 'bg-primary-tint' : ''}`}>
      <StepIcon status={step.status} />
      <span className={`w-[236px] shrink-0 truncate text-small ${labelCls}`}>{step.label || labelFor(step.id)}</span>
      {detail && (
        <span className={`min-w-0 flex-1 truncate text-small ${running ? 'text-primary-ink' : 'text-ink-2'}`} title={detail}>
          {detail}
        </span>
      )}
    </li>
  );
}

function StepIcon({ status }: { status: StepView['status'] }) {
  const base = 'flex h-4 w-4 shrink-0 items-center justify-center rounded-full';
  switch (status) {
    case 'done':
      return (
        <span className={`${base} bg-success-tint text-success`} aria-label="done">
          <Check size={11} strokeWidth={3} aria-hidden="true" />
        </span>
      );
    case 'failed':
      return (
        <span className={`${base} bg-danger-tint text-danger`} aria-label="failed">
          <X size={11} strokeWidth={3} aria-hidden="true" />
        </span>
      );
    case 'running':
      return (
        <span className={base} aria-label="running">
          <span className="h-1.5 w-1.5 animate-halo rounded-full bg-primary" />
        </span>
      );
    case 'skipped':
      return (
        <span className={`${base} text-ink-4`} aria-label="skipped">
          <Minus size={12} aria-hidden="true" />
        </span>
      );
    default:
      return (
        <span className={base} aria-label="pending">
          <span className="h-[7px] w-[7px] rounded-full border-[1.5px] border-ink-4" />
        </span>
      );
  }
}

/* ------------------------------------------------------------------ finished */

function StepsSummary({ run, done, total, open, onToggle }: { run: RunView; done: number; total: number; open: boolean; onToggle: () => void }) {
  const failedStep = run.outcome?.status === 'failed' ? run.outcome.error.step : undefined;
  const beforeTransfer = run.info.kind === 'deploy' && failedStep && phaseOf('deploy', failedStep) === 'local';
  return (
    <Card>
      <div className="flex h-12 items-center gap-3 pr-3 pl-4">
        <List size={16} className="text-ink-3" aria-hidden="true" />
        <p className="flex-1 text-body text-ink-2">{beforeTransfer ? 'Stopped before transfer' : `${done} of ${total} steps complete`}</p>
        <Button variant="ghost" size="sm" className="!text-primary hover:!bg-primary-tint" iconRight={open ? ChevronUp : ChevronDown} onClick={onToggle} aria-expanded={open}>
          {open ? 'Hide steps' : `Show all ${total} steps`}
        </Button>
      </div>
      {open && <Stepper run={run} compact={false} className="border-t border-line px-2 py-3" />}
    </Card>
  );
}

function ResultBlock({ run, onAgain, onDone, onOpenLog }: { run: RunView; onAgain: () => void; onDone: () => void; onOpenLog: () => void }) {
  const { setScreen, openTargetForm, setSelectedTargetId } = useStore();
  const outcome = run.outcome!;
  const deploy = run.info.kind === 'deploy';
  const took = formatDuration(new Date(outcome.finishedAt).getTime() - new Date(run.info.startedAt).getTime());

  if (outcome.status === 'succeeded') {
    const ids: Array<[string, string]> = [];
    if (deploy) {
      if (outcome.deploymentId) ids.push(['Deployment ID', outcome.deploymentId]);
      if (outcome.backupId) ids.push(['Backup ID', outcome.backupId]);
    } else if (outcome.deploymentId) ids.push(['Rollback job ID', outcome.deploymentId]);
    return (
      <div>
        <ResultHead icon={Check} tone="good" title={deploy ? `Published to ${hostOf(run.targetLabel)}` : `Rolled back ${run.targetLabel}`}>
          {deploy
            ? `Finished at ${formatClock(outcome.finishedAt)} · took ${took} · the server confirmed the site was published.`
            : run.rollbackOf
              ? `The site is back to how it was on ${formatShortDateTime(run.rollbackOf.createdAt)}.`
              : 'The server confirmed the rollback.'}
        </ResultHead>
        {ids.length > 0 && <div className={`mt-6 grid gap-4 ${ids.length > 1 ? 'grid-cols-2' : ''}`}>{ids.map(([k, v]) => <CopyField key={k} label={k} value={v} />)}</div>}
        <Actions>
          <Button variant="primary" iconRight={ExternalLink} onClick={() => openExternal(run.targetLabel)}>
            Open live site
          </Button>
          {deploy && !run.info.resumes ? (
            <>
              <Button
                onClick={() => {
                  setSelectedTargetId(run.info.targetId);
                  setScreen('history');
                }}
              >
                View in History
              </Button>
              <Button variant="ghost" onClick={onDone}>
                Publish again
              </Button>
            </>
          ) : (
            <Button onClick={onDone}>Done</Button>
          )}
        </Actions>
      </div>
    );
  }

  if (outcome.status === 'cancelled') {
    const lastDone = [...run.steps].reverse().find((s) => s.status === 'done');
    return (
      <div>
        <ResultHead icon={Square} tone="neutral" title={deploy ? 'Publishing cancelled' : 'Rollback cancelled'}>
          Cancelled. Check the log for the last step that finished before the cancel.
        </ResultHead>
        <div className="mt-4 space-y-3 text-body text-ink-2">
          {lastDone && (
            <p>
              <span className="font-semibold text-ink">Last finished step:</span> {lastDone.label}
            </p>
          )}
          {untouchedForSure(run) && <NothingChanged />}
        </div>
        <Actions>
          <Button variant="primary" onClick={onAgain}>
            Start again
          </Button>
          <Button onClick={onOpenLog}>Open log</Button>
        </Actions>
      </div>
    );
  }

  const error = outcome.error;
  const secretProblem = error.code === 'SECRET_UNREADABLE';
  const helpUrl = troubleshootingUrl(error.code);
  const failedStep = error.step ? run.steps.find((s) => s.id === error.step) : run.steps.find((s) => s.status === 'failed');
  return (
    <div>
      <ResultHead icon={CircleAlert} tone="bad" title={deploy ? 'Publishing failed' : 'Rollback failed'}>
        {error.message}
      </ResultHead>
      {(error.hint || helpUrl) && (
        <div className="mt-5 rounded-lg border border-line bg-surface-2 px-3.5 py-3">
          <p className="text-body font-semibold text-ink">What to do</p>
          {error.hint && <p className="mt-1 text-body text-ink-2">{error.hint}</p>}
          {helpUrl && <FixLink url={helpUrl} className="mt-1" />}
        </div>
      )}
      <div className="mt-4 flex items-center justify-between gap-4">
        {failedStep && !secretProblem && (
          <p className="text-body text-ink-2">
            <span className="font-semibold text-ink">Stopped at:</span> {failedStep.label}
          </p>
        )}
        <CodeChip code={error.code} />
      </div>
      {untouchedForSure(run) && !secretProblem && (
        <div className="mt-4">
          <NothingChanged />
        </div>
      )}
      <Actions>
        {secretProblem ? (
          <Button variant="primary" onClick={() => openTargetForm({ kind: 'edit', id: run.info.targetId })}>
            Edit target
          </Button>
        ) : (
          <>
            <Button variant="primary" onClick={onAgain}>
              Try again
            </Button>
            <CopyErrorButton error={error} />
            <Button variant="ghost" onClick={onOpenLog}>
              Open log
            </Button>
          </>
        )}
      </Actions>
    </div>
  );
}

function CopyErrorButton({ error }: { error: AppErrorPayload }) {
  const [copied, setCopied] = useState(false);
  const help = troubleshootingUrl(error.code);
  const text = [`${error.code}: ${error.message}`, error.hint && `What to do: ${error.hint}`, error.step && `Step: ${error.step}`, help && `Help: ${help}`]
    .filter(Boolean)
    .join('\n');
  return (
    <Button
      icon={copied ? Check : undefined}
      onClick={() =>
        void copyText(text).then((ok) => {
          setCopied(ok);
          if (ok) setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {copied ? 'Copied' : 'Copy error details'}
    </Button>
  );
}

/**
 * Whether the run can say the live site was not touched. A run that finishes an
 * unfinished job can't: the switch-over may have started before the app closed.
 */
function untouchedForSure(run: RunView): boolean {
  return !run.info.resumes && !liveSiteChanged(run);
}

function NothingChanged() {
  return (
    <p className="flex items-center gap-2 text-body text-ink-2">
      <ShieldCheck size={16} className="text-ink-3" aria-hidden="true" /> Nothing changed on the live site.
    </p>
  );
}

function ResultHead({ icon, tone, title, children }: { icon: typeof Check; tone: 'good' | 'bad' | 'neutral'; title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <IconTile icon={icon} tone={tone} size={56} className="!rounded-full" />
      <div className="min-w-0">
        <h3 className="text-[22px] leading-7 font-semibold tracking-tight text-ink">{title}</h3>
        <p className="mt-1 text-body text-ink-2">{children}</p>
      </div>
    </div>
  );
}

function Actions({ children }: { children: React.ReactNode }) {
  return <div className="mt-6 flex items-center gap-2 border-t border-line pt-4">{children}</div>;
}

/* ------------------------------------------------------------------ log */

type Filter = 'all' | 'warn' | 'error';

function LogDrawer({ run, open, onToggle }: { run: RunView; open: boolean; onToggle: () => void }) {
  const [showDebug, setShowDebug] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [follow, setFollow] = useState(true);
  const [search, setSearch] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const visible = useMemo(() => {
    const q = search?.trim().toLowerCase();
    return run.logs.filter(
      (l) =>
        (showDebug || l.level !== 'debug') &&
        (filter === 'all' || l.level === filter) &&
        (!q || l.message.toLowerCase().includes(q)),
    );
  }, [run.logs, showDebug, filter, search]);
  const total = showDebug ? run.logs.length : run.logs.filter((l) => l.level !== 'debug').length;

  useEffect(() => {
    if (open && follow && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [visible.length, follow, open]);

  const copy = () => {
    void copyText(logText(run.logs)).then((ok) => {
      setCopied(ok);
      if (ok) setTimeout(() => setCopied(false), 1500);
    });
  };
  const { showToast } = useStore();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const saved = await call(getApi().saveLog(logText(run.logs), run.info.kind, run.info.startedAt));
      if (saved) showToast('good', `Log saved to ${saved}`);
    } catch (e) {
      showToast('bad', errorPayload(e).message);
    } finally {
      setSaving(false);
    }
  };

  const dark = open;
  return (
    <section
      className={`overflow-hidden rounded-lg border ${dark ? 'border-terminal-line bg-terminal text-slate-200' : 'border-line bg-surface shadow-card'}`}
      aria-label="Activity log"
    >
      <div className="flex h-12 items-center gap-2 pr-3 pl-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className={`flex h-8 items-center gap-2 rounded-md px-1.5 focus-visible:outline-2 focus-visible:outline-primary ${dark ? 'hover:bg-white/5' : 'hover:bg-surface-2'}`}
        >
          {open ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
          <Terminal size={16} aria-hidden="true" className={dark ? 'text-slate-400' : 'text-ink-2'} />
          <span className={`text-body font-semibold ${dark ? 'text-white' : 'text-ink'}`}>Activity log</span>
        </button>
        <span className={`rounded-md px-2 py-0.5 text-caption font-medium ${dark ? 'bg-white/10 text-slate-300' : 'bg-surface-2 text-ink-2'}`}>
          {total} {total === 1 ? 'line' : 'lines'}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <span id={`${run.info.runId}-details`} className={`text-small ${dark ? 'text-slate-300' : 'text-ink-2'}`}>
            Show details
          </span>
          <Switch size="sm" checked={showDebug} onChange={setShowDebug} labelledBy={`${run.info.runId}-details`} />
          <IconButton
            icon={Search}
            label="Search the log"
            onClick={() => {
              if (!open) onToggle();
              setSearch((s) => (s === null ? '' : null));
            }}
            className={`ml-1 border ${dark ? 'border-white/15 text-slate-300 hover:bg-white/10 hover:text-white' : 'border-line'}`}
          />
          <IconButton
            icon={copied ? Check : Copy}
            label={copied ? 'Copied' : 'Copy the log'}
            onClick={copy}
            className={`border ${dark ? 'border-white/15 text-slate-300 hover:bg-white/10 hover:text-white' : 'border-line'}`}
          />
          <IconButton
            icon={Download}
            label="Save the log to a file"
            onClick={() => void save()}
            disabled={saving}
            className={`border ${dark ? 'border-white/15 text-slate-300 hover:bg-white/10 hover:text-white' : 'border-line'}`}
          />
        </div>
      </div>
      {open && (
        <>
          <div className="flex h-10 items-center gap-1.5 border-t border-terminal-line px-4">
            {(
              [
                ['all', 'All'],
                ['warn', 'Warnings'],
                ['error', 'Errors'],
              ] as const
            ).map(([f, label]) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={`h-6 rounded-md border px-2 text-caption font-medium ${
                  filter === f ? 'border-indigo-400/40 bg-indigo-400/20 text-white' : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
            {search !== null && (
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find in log"
                aria-label="Find in log"
                className="ml-2 h-6 w-48 rounded-md border border-white/15 bg-white/5 px-2 text-caption text-white placeholder:text-slate-500 focus:outline-1 focus:outline-indigo-400"
              />
            )}
            <span className="ml-auto text-caption text-slate-400">
              Showing {visible.length === total ? `all ${total}` : `${visible.length} of ${total}`}
            </span>
            <span id={`${run.info.runId}-follow`} className="ml-3 text-small text-slate-300">
              Follow
            </span>
            <Switch size="sm" checked={follow} onChange={setFollow} labelledBy={`${run.info.runId}-follow`} />
          </div>
          <div
            ref={ref}
            className="max-h-56 min-h-24 overflow-auto border-t border-terminal-line px-4 py-2.5 font-mono text-[12px] leading-[18px]"
            tabIndex={0}
            aria-label="Deployment log"
          >
            {visible.length === 0 ? (
              <p className="text-slate-500">{run.logs.length === 0 ? (run.outcome ? 'The engine sent no log lines.' : 'Waiting for the engine…') : 'No lines match.'}</p>
            ) : (
              visible.map((l, i) => <LogRow key={l.seq} line={l} latest={!run.outcome && i === visible.length - 1} />)
            )}
          </div>
        </>
      )}
    </section>
  );
}

const LEVEL_CLASS: Record<LogLine['level'], string> = {
  debug: 'text-slate-500',
  info: 'text-slate-200',
  warn: 'text-amber-300',
  error: 'text-red-300',
};

function LogRow({ line, latest }: { line: LogLine; latest: boolean }) {
  return (
    <div className={`flex gap-4 whitespace-pre-wrap break-all ${latest && line.level === 'info' ? 'text-indigo-300' : LEVEL_CLASS[line.level]}`}>
      <span className="shrink-0 text-slate-500 select-none">{formatTime(line.at)}</span>
      <span className="min-w-0">{line.message}</span>
    </div>
  );
}

/** The log as text, one line per entry, everything including details: what Copy and Save give. */
export function logText(lines: readonly LogLine[]): string {
  return lines.map((l) => `${l.at} [${l.level}] ${l.message}`).join('\n');
}
