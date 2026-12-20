import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { registerSecret } from '../src/main/errors';
import { runStartup, type StartupFailureDeps } from '../src/main/startup';

function recorder() {
  const calls = { boxes: [] as { title: string; content: string }[], logs: [] as string[], exits: [] as number[] };
  const deps: StartupFailureDeps = {
    showErrorBox: (title, content) => calls.boxes.push({ title, content }),
    log: (line) => calls.logs.push(line),
    exit: (code) => calls.exits.push(code),
  };
  return { calls, deps };
}

describe('when the app fails to start', () => {
  it('tells the user, logs the error and quits instead of running with no window', async () => {
    const { calls, deps } = recorder();
    await runStartup(async () => {
      throw new Error('No handler for app:status');
    }, deps);
    expect(calls.boxes).toHaveLength(1);
    expect(calls.boxes[0]!.title).toBe('Shipcove could not start');
    expect(calls.boxes[0]!.content).toContain('No handler for app:status');
    expect(calls.logs.some((l) => l.includes('No handler for app:status'))).toBe(true);
    expect(calls.exits).toEqual([1]);
  });

  it('keeps secrets out of the message and the log', async () => {
    const { calls, deps } = recorder();
    const forget = registerSecret('s3cret-value-123');
    try {
      await runStartup(async () => {
        throw new Error('bad key s3cret-value-123');
      }, deps);
    } finally {
      forget();
    }
    expect(calls.boxes[0]!.content).not.toContain('s3cret-value-123');
    expect(calls.logs.join('\n')).not.toContain('s3cret-value-123');
  });

  it('does nothing extra when startup works', async () => {
    const { calls, deps } = recorder();
    let ran = false;
    await runStartup(async () => {
      ran = true;
    }, deps);
    expect(ran).toBe(true);
    expect(calls).toEqual({ boxes: [], logs: [], exits: [] });
  });

  it('is how the main process starts', () => {
    const main = fs.readFileSync(path.join(__dirname, '../src/main/main.ts'), 'utf8');
    expect(main).toMatch(/app\.whenReady\(\)\.then\(\(\) =>\s*runStartup\(/);
  });
});
