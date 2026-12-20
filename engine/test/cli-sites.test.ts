import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const CLI = path.join(__dirname, '../src/cli.ts');

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** Runs the command line from source, the way `shipcove-engine` runs once built. */
async function cli(args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await run(process.execPath, ['--import', 'tsx', CLI, ...args], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, ...env },
  });
  return stdout;
}

describe('shipcove-engine sites with no sites', () => {
  it('lists the files it looked in, not [object Object]', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-cli-sites-'));
    cleanup.push(dir);
    const studio = path.join(dir, 'studio');
    const out = await cli(['sites'], { DEV_CONFIG_DIR: studio, APPDATA: dir, XDG_CONFIG_HOME: dir, HOME: dir, USERPROFILE: dir });
    expect(out).toContain('No Studio sites found. Looked in:');
    expect(out).not.toContain('[object Object]');
    expect(out).toContain(`${path.join(studio, 'config.json')} (not found)`);
    expect(out).toContain(`${path.join(studio, 'cli.json')} (not found)`);
  }, 30_000);

  it('says why a file it found was not used', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-cli-sites-'));
    cleanup.push(dir);
    const config = path.join(dir, 'broken.json');
    await writeFile(config, '{ not json');
    const out = await cli(['sites', '--studio-config', config], {});
    expect(out).toContain(`${config} (not valid JSON: `);
  }, 30_000);
});
