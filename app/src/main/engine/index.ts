import type { EngineAdapter } from './adapter';
import { UnwiredEngine } from './unwired';

/**
 * Picks the engine implementation for this build.
 *
 * The real engine lives in /engine (branch wpship/engine). Until it is merged
 * and wired here, the app uses UnwiredEngine, which refuses every operation
 * and says so in the UI. Wiring it is meant to be this one function.
 */
export function createEngine(): EngineAdapter {
  return new UnwiredEngine(
    'The /engine package has not been merged into this build yet. Detection, testing, publishing and rollback stay disabled until it is.',
  );
}
