import type { RunKind, RunStarted } from '../shared/types';

/** What RunGuard needs from Electron and the RunManager. Plain functions, so tests need no Electron. */
export interface RunGuardDeps {
  /** The publish or rollback running now, if any. */
  current: () => RunStarted | null;
  /** Asks the run to stop at the next safe point (RunManager.cancel). */
  cancel: (runId: string) => void;
  /** Resolves once no run is active, or after `timeoutMs`. Without a timeout it waits for the run to end, however long that takes. */
  whenIdle: (timeoutMs?: number) => Promise<unknown>;
  /** Asks the user whether to quit while a run is going. True means quit. */
  confirmQuit: (kind: RunKind) => Promise<boolean>;
  /** Really quits (app.quit()). Called again after the user said yes. */
  quit: () => void;
  /** Electron's powerSaveBlocker, or a stand-in. */
  powerSave: { start: () => number; stop: (id: number) => void };
  log?: (line: string) => void;
}

/**
 * How long to wait for a stopped run to wind down before quitting anyway. A run
 * that is switching the live site over does not stop half-way, so this is a cap.
 */
export const STOP_WAIT_MS = 15_000;

/**
 * Keeps a running publish or rollback from being cut off by accident: the
 * computer is kept from going to sleep while it runs, and quitting Shipcove
 * asks first. After a yes the run is stopped the same way the Cancel button
 * stops it (so an upload is cancelled on the server), then Shipcove quits.
 */
export class RunGuard {
  private blockerId: number | null = null;
  private asking = false;
  private stopping = false;
  private quitConfirmed = false;

  constructor(private readonly deps: RunGuardDeps) {}

  /** Call when a run starts. */
  runStarted(): void {
    if (this.blockerId !== null) return;
    try {
      this.blockerId = this.deps.powerSave.start();
    } catch (error) {
      // Sleep prevention is a help, not a requirement: the run goes on without it.
      this.deps.log?.(`Could not keep the computer awake during the run: ${String(error)}`);
    }
  }

  /** Call when a run ends, however it ended. */
  runEnded(): void {
    if (this.blockerId === null) return;
    const id = this.blockerId;
    this.blockerId = null;
    try {
      this.deps.powerSave.stop(id);
    } catch (error) {
      this.deps.log?.(`Could not let the computer sleep again: ${String(error)}`);
    }
  }

  /** True while the computer is being kept awake for a run. */
  keepingAwake(): boolean {
    return this.blockerId !== null;
  }

  /**
   * Whether Shipcove may quit right now. With a run going and no answer yet,
   * this asks the user (once, however many times quitting is tried) and
   * returns false; the caller then cancels the quit. If the user says yes,
   * the run is stopped and `quit` is called again, and this returns true.
   */
  requestQuit(): boolean {
    if (this.quitConfirmed) return true;
    // Already stopping: keep the app open and don't ask again.
    if (this.stopping) return false;
    const run = this.deps.current();
    if (!run) return true;
    if (!this.asking) void this.ask(run);
    return false;
  }

  private async ask(run: RunStarted): Promise<void> {
    this.asking = true;
    let yes = false;
    try {
      yes = await this.deps.confirmQuit(run.kind);
    } catch (error) {
      this.deps.log?.(`Could not ask before quitting: ${String(error)}`);
    } finally {
      this.asking = false;
    }
    if (!yes) return;
    this.stopping = true;
    // The run may have ended while the question was up.
    const still = this.deps.current();
    if (still) {
      try {
        this.deps.cancel(still.runId);
      } catch {
        // It finished in the meantime.
      }
      // A pull must not be abandoned mid-import: wait for it to end, however
      // long it takes. Other runs wind down within a cap.
      await this.deps.whenIdle(still.kind === 'pull' ? undefined : STOP_WAIT_MS);
    }
    this.quitConfirmed = true;
    this.deps.quit();
  }
}

/** The words of the "quit while running?" question. */
export function quitPrompt(kind: RunKind): { title: string; message: string; detail: string; buttons: [string, string] } {
  if (kind === 'pull') {
    return {
      title: 'Shipcove',
      message: 'Quit while a pull is running?',
      detail:
        'Quitting stops the pull. If it is importing the database, Shipcove waits for the import to finish and puts the Studio site back as it was before quitting. ' +
        'Nothing on the live site changes.',
      buttons: ['Keep pulling', 'Stop the pull and quit'],
    };
  }
  const what = kind === 'deploy' ? 'publish' : 'rollback';
  return {
    title: 'Shipcove',
    message: `Quit while a ${what} is running?`,
    detail:
      `Quitting stops the ${what}. If the server hasn't started applying it yet, the live site is left exactly as it is. ` +
      `If it has, the job stays unfinished on the server, and new publishes to that site are turned down until it is finished or cancelled.`,
    buttons: [kind === 'deploy' ? 'Keep publishing' : 'Keep rolling back', `Stop the ${what} and quit`],
  };
}
