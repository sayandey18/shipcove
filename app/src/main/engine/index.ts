import type { EngineAdapter } from './adapter';
import { RealEngine } from './real';

/**
 * Picks the engine implementation for this build: the real @shipcove/engine
 * (the /engine folder), bundled into the main process by esbuild.
 */
export function createEngine(): EngineAdapter {
  return new RealEngine();
}
