import { LINKS } from '../shared/updates';
import { toErrorPayload } from './errors';

/** What the main process needs to report a failed start. Plain functions, so tests need no Electron. */
export interface StartupFailureDeps {
  showErrorBox: (title: string, content: string) => void;
  log: (line: string) => void;
  exit: (code: number) => void;
}

/**
 * Runs the main process's start-up. If it throws, no window would ever open
 * and Shipcove would keep running out of sight (holding the single-instance
 * lock), so tell the user what went wrong and quit.
 */
export async function runStartup(start: () => Promise<void>, deps: StartupFailureDeps): Promise<void> {
  try {
    await start();
  } catch (error) {
    // The message is scrubbed of registered secrets, like every other error the app shows.
    const { message } = toErrorPayload(error);
    deps.log(`Shipcove could not start: ${message}`);
    deps.showErrorBox(
      'Shipcove could not start',
      `${message}\n\nTry opening Shipcove again. If this keeps happening, report it with this message at ${LINKS.issues}`,
    );
    deps.exit(1);
  }
}
