import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runStudioCli, type StudioCli } from '../src/studio/cli';

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A stand-in cli/main.mjs that prints "started", sleeps, prints "done", then exits. */
async function makeCli(sleepMs: number): Promise<{ cli: StudioCli; dir: string }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-cli-run-'));
  cleanup.push(dir);
  const script = path.join(dir, 'main.mjs');
  await writeFile(
    script,
    `console.log('started');\nawait new Promise((r) => setTimeout(r, ${sleepMs}));\nconsole.log('done');\n`,
  );
  return { cli: { node: process.execPath, nodeEnv: {}, script, foundVia: 'test' }, dir };
}

describe('runStudioCli waitForExit', () => {
  it('does not kill the process on abort: it waits, resolves, and reports aborted', async () => {
    const { cli } = await makeCli(150);
    const controller = new AbortController();
    const seen: string[] = [];
    const promise = runStudioCli(cli, [], {
      signal: controller.signal,
      waitForExit: true,
      onLine: (line) => {
        seen.push(line);
        if (line === 'started') controller.abort();
      },
    });
    const result = await promise;
    expect(result.aborted).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(seen).toContain('started');
    expect(seen).toContain('done');
  });

  it('ignores the timeout when waitForExit is set', async () => {
    const { cli } = await makeCli(150);
    const result = await runStudioCli(cli, [], { timeoutMs: 30, waitForExit: true });
    expect(result.aborted).toBe(false);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('done');
  });

  it('still kills on abort without waitForExit', async () => {
    const { cli } = await makeCli(5000);
    const controller = new AbortController();
    const promise = runStudioCli(cli, [], {
      signal: controller.signal,
      onLine: (line) => {
        if (line === 'started') controller.abort();
      },
    });
    await expect(promise).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});
