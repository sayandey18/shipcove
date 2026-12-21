import type {
  AppErrorPayload,
  DeployStepId,
  EngineEvent,
  LogLevel,
  RollbackStepId,
  RunKind,
  RunMessage,
  RunOutcome,
  RunStarted,
  StepStatus,
} from '../../shared/types';

export interface StepView {
  id: string;
  label: string;
  status: StepStatus;
  message?: string;
}

export interface LogLine {
  seq: number;
  level: LogLevel;
  message: string;
  at: string;
}

export interface ProgressView {
  step: string;
  current: number;
  total: number;
  unit?: 'bytes' | 'files' | 'rows';
}

export interface RunView {
  info: RunStarted;
  /** Names shown in the confirm step, kept for the summary. */
  sourceLabel?: string;
  targetLabel: string;
  /** For a rollback: the job it undoes, for the "back to how it was on …" line. */
  rollbackOf?: { id: string; createdAt: string };
  steps: StepView[];
  progress?: ProgressView;
  logs: LogLine[];
  /** Errors the engine reported along the way (the run may still fail at the end). */
  errors: AppErrorPayload[];
  outcome?: RunOutcome;
  cancelRequested: boolean;
}

/** Labels for the step names in docs/PROTOCOL.md, plus the engine's local steps. */
export const STEP_LABELS: Record<string, string> = {
  export: 'Export the Studio site',
  package: 'Build and check the package',
  upload: 'Upload to the server',
  preflight: 'Server checks',
  extract: 'Unpack files on the server',
  db_import: 'Import the database',
  db_prepare: 'Prepare tables and settings',
  db_replace: 'Replace URLs',
  backup_db: 'Back up production',
  swap: 'Switch production over',
  cleanup: 'Clean up',
  pull_check: 'Check the Studio site and the live site',
  pull_export: 'The live site exports its database and files',
  pull_download: 'Download the export',
  pull_unpack: 'Unpack and check every file',
  pull_backup: 'Keep a copy of the Studio site',
  pull_import: 'Import the database into Studio',
};

export const PLANNED_STEPS: { deploy: DeployStepId[]; rollback: RollbackStepId[]; pull: string[] } = {
  deploy: ['export', 'package', 'upload', 'preflight', 'extract', 'db_import', 'db_prepare', 'db_replace', 'backup_db', 'swap', 'cleanup'],
  rollback: ['preflight', 'db_import', 'db_prepare', 'backup_db', 'swap', 'cleanup'],
  pull: ['pull_check', 'pull_export', 'pull_download', 'pull_unpack', 'pull_backup', 'pull_import'],
};

/**
 * The steps a run is expected to go through. Finishing a job left unfinished on
 * the server skips the steps on this computer: the package is already uploaded.
 */
export function plannedSteps(info: Pick<RunStarted, 'kind' | 'resumes' | 'scope'>): string[] {
  let steps: string[] = PLANNED_STEPS[info.kind];
  // A files-only job never touches the live database (PROTOCOL.md §3.5).
  if (info.scope === 'files') steps = steps.filter((step) => !DATABASE_STEPS.has(step));
  return info.resumes ? steps.filter((step) => phaseOf(info.kind, step) === 'server') : steps;
}

/** The server steps that work on the database. */
const DATABASE_STEPS = new Set(['db_import', 'db_prepare', 'db_replace', 'backup_db']);

/** Keep the log pane bounded; a long export can emit tens of thousands of lines. */
export const MAX_LOG_LINES = 5000;

export type RunAction =
  | { type: 'started'; info: RunStarted; sourceLabel?: string; targetLabel: string; rollbackOf?: { id: string; createdAt: string } }
  | { type: 'message'; message: RunMessage }
  | { type: 'cancel-requested' }
  | { type: 'dismissed' };

export interface RunState {
  current: RunView | null;
  seq: number;
}

export const initialRunState: RunState = { current: null, seq: 0 };

export function labelFor(step: string): string {
  return STEP_LABELS[step] ?? step.charAt(0).toUpperCase() + step.slice(1).replace(/[-_]/g, ' ');
}

export function runReducer(state: RunState, action: RunAction): RunState {
  switch (action.type) {
    case 'started':
      return {
        seq: state.seq,
        current: {
          info: action.info,
          ...(action.sourceLabel ? { sourceLabel: action.sourceLabel } : {}),
          targetLabel: action.targetLabel,
          ...(action.rollbackOf ? { rollbackOf: action.rollbackOf } : {}),
          steps: plannedSteps(action.info).map((id) => ({ id, label: labelFor(id), status: 'pending' })),
          logs: [],
          errors: [],
          cancelRequested: false,
        },
      };
    case 'cancel-requested':
      return state.current ? { ...state, current: { ...state.current, cancelRequested: true } } : state;
    case 'dismissed':
      return state.current?.outcome ? { ...state, current: null } : state;
    case 'message': {
      const run = state.current;
      // Ignore messages for a run we are not showing (for example after a reload).
      if (!run || run.info.runId !== action.message.runId || run.outcome) return state;
      if (action.message.kind === 'finished') return finish(state, run, action.message.outcome);
      return applyEvent(state, run, action.message.event);
    }
  }
}

function applyEvent(state: RunState, run: RunView, event: EngineEvent): RunState {
  switch (event.type) {
    case 'step': {
      const exists = run.steps.some((s) => s.id === event.step);
      const steps = exists
        ? run.steps.map((s) =>
            s.id === event.step
              ? { ...s, status: event.status, ...(event.message ? { message: event.message } : {}) }
              : s,
          )
        : [...run.steps, { id: event.step, label: labelFor(event.step), status: event.status, ...(event.message ? { message: event.message } : {}) }];
      const progress = run.progress && run.progress.step === event.step && event.status !== 'running' ? undefined : run.progress;
      return { ...state, current: { ...run, steps, ...(progress ? { progress } : { progress: undefined }) } };
    }
    case 'progress':
      return {
        ...state,
        current: {
          ...run,
          progress: {
            step: event.step,
            current: Math.max(0, event.current),
            total: Math.max(0, event.total),
            ...(event.unit ? { unit: event.unit } : {}),
          },
        },
      };
    case 'log': {
      const seq = state.seq + 1;
      const level: LogLevel = event.level === 'warning' ? 'warn' : event.level;
      const logs = [...run.logs, { seq, level, message: event.message, at: event.at }];
      if (logs.length > MAX_LOG_LINES) logs.splice(0, logs.length - MAX_LOG_LINES);
      return { seq, current: { ...run, logs } };
    }
    case 'error': {
      const err: AppErrorPayload = {
        code: event.code,
        message: event.message,
        ...(event.hint ? { hint: event.hint } : {}),
        ...(event.step ? { step: event.step } : {}),
      };
      const seq = state.seq + 1;
      const logs = [...run.logs, { seq, level: 'error' as const, message: `${event.code}: ${event.message}`, at: new Date().toISOString() }];
      return { seq, current: { ...run, errors: [...run.errors, err], logs } };
    }
  }
}

function finish(state: RunState, run: RunView, outcome: RunOutcome): RunState {
  // A step still "running" when the run ends did not finish: mark it by outcome.
  const endStatus: StepStatus = outcome.status === 'succeeded' ? 'done' : 'failed';
  const failedStep = outcome.status === 'failed' ? outcome.error.step : undefined;
  const steps = run.steps.map((s): StepView => {
    if (s.status === 'running') return { ...s, status: outcome.status === 'cancelled' ? 'skipped' : endStatus };
    if (failedStep && s.id === failedStep && s.status !== 'done') return { ...s, status: 'failed' };
    if (s.status === 'pending' && outcome.status !== 'succeeded') return { ...s, status: 'skipped' };
    return s;
  });
  return { ...state, current: { ...run, steps, progress: undefined, outcome } };
}

/** Where each step runs, for the stepper's group headings. */
export function phaseOf(kind: RunKind, step: string): 'local' | 'transfer' | 'server' {
  if (kind === 'rollback') return 'server';
  if (kind === 'pull') return step === 'pull_export' ? 'server' : step === 'pull_download' ? 'transfer' : 'local';
  if (step === 'export' || step === 'package') return 'local';
  if (step === 'upload') return 'transfer';
  return 'server';
}

export const PHASE_LABELS = { local: 'On this computer', transfer: 'Transfer', server: 'On the server' } as const;

/** Overall progress: finished steps plus the share of the running step that is done. */
export function overallProgress(run: RunView): { done: number; total: number; percent: number } {
  const total = run.steps.length || 1;
  const done = run.steps.filter((s) => s.status === 'done').length;
  if (run.outcome?.status === 'succeeded') return { done, total, percent: 100 };
  let fraction = 0;
  const running = run.steps.find((s) => s.status === 'running');
  if (running && run.progress?.step === running.id && run.progress.total > 0) {
    fraction = Math.min(1, Math.max(0, run.progress.current / run.progress.total));
  }
  return { done, total, percent: Math.min(100, Math.floor(((done + fraction) / total) * 100)) };
}

/** True once production was switched over; before that a stop or failure left the live site alone. */
export function liveSiteChanged(run: RunView): boolean {
  return run.steps.some((s) => s.id === 'swap' && (s.status === 'done' || s.status === 'running' || s.status === 'failed'));
}

export function isRunActive(run: RunView | null): boolean {
  return !!run && !run.outcome;
}

/**
 * Whether the chosen Studio site may change from `current` to `next`. While a publish or a
 * rollback is running, the site stays put, so the screens keep showing the site being worked on.
 */
export function canChooseSite(run: RunView | null, current: string | null, next: string | null): boolean {
  return !isRunActive(run) || next === current;
}

/** The line shown beside a site the user cannot switch to while a run is going. */
export function siteLockReason(run: RunView | null): string | null {
  if (!run || !isRunActive(run)) return null;
  if (run.info.kind === 'pull') return 'You can switch sites when the pull finishes';
  return run.info.kind === 'rollback' ? 'You can switch sites when the rollback finishes' : 'You can switch sites when the publish finishes';
}

/** Why a Studio site can't be pulled into right now: pulling needs SQLite and no other run going (a running pull into this site can be reopened). */
export function pullBlockedReason(site: { id: string; database: string }, run: RunView | null): string | null {
  if (site.database !== 'sqlite') return 'Pulling works with Studio sites that use SQLite.';
  if (run && run.info.kind === 'pull' && run.info.siteId === site.id) return null;
  if (isRunActive(run)) return 'Wait for the running publish, rollback or pull to finish.';
  return null;
}
