import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { locateStudioCli } from '../src/studio/cli';
import { detectStudioSites } from '../src/studio/detect';

const cleanup: string[] = [];
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await rm(dir, { recursive: true, force: true });
});
async function tmp(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'shipcove-cli-'));
  cleanup.push(dir);
  return dir;
}
async function put(file: string, content: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

/** The Studio .deb layout: <resources>/bin/{studio-cli.sh,node} and <resources>/cli/main.mjs. */
async function fakeLinuxStudio(root: string): Promise<{ resources: string; launcher: string }> {
  const resources = path.join(root, 'usr/lib/studio/resources');
  const launcher = path.join(resources, 'bin/studio-cli.sh');
  await put(launcher, '#!/bin/sh\n');
  await put(path.join(resources, 'bin/node'), '');
  await chmod(path.join(resources, 'bin/node'), 0o755);
  await put(path.join(resources, 'cli/main.mjs'), '');
  return { resources, launcher };
}

describe.skipIf(process.platform === 'win32')('finding the Studio CLI on Linux', () => {
  it('follows ~/.local/bin/studio to the Desktop app\'s studio-cli.sh', async () => {
    const root = await tmp();
    const { resources, launcher } = await fakeLinuxStudio(root);
    const localBin = path.join(root, 'home/.local/bin');
    await mkdir(localBin, { recursive: true });
    await symlink(launcher, path.join(localBin, 'studio'));

    const cli = locateStudioCli({ platform: 'linux', homeDir: path.join(root, 'home'), env: { PATH: localBin } });
    expect(cli.script).toBe(path.join(resources, 'cli/main.mjs'));
    expect(cli.node).toBe(path.join(resources, 'bin/node'));
    expect(cli.foundVia).toContain('PATH');
  });

  it('uses the launcher Studio recorded in ~/.studio/config.json', async () => {
    const root = await tmp();
    const { resources, launcher } = await fakeLinuxStudio(root);
    const home = path.join(root, 'home');
    await put(path.join(home, '.studio/config.json'), JSON.stringify({ version: 2, sites: [], install: { desktopCli: { version: '1.10.0', launcherPath: launcher } } }));

    const cli = locateStudioCli({ platform: 'linux', homeDir: home, env: { PATH: '' } });
    expect(cli.script).toBe(path.join(resources, 'cli/main.mjs'));
    expect(cli.foundVia).toBe('Studio config (desktopCli)');
  });

  it('still follows an npm symlink straight to main.mjs', async () => {
    const root = await tmp();
    const main = path.join(root, 'lib/node_modules/wp-studio/dist/cli/main.mjs');
    await put(main, '');
    await mkdir(path.join(root, 'bin'), { recursive: true });
    await symlink(main, path.join(root, 'bin/studio'));

    const cli = locateStudioCli({ platform: 'linux', homeDir: root, env: { PATH: path.join(root, 'bin') } });
    expect(cli.script).toBe(main);
  });
});

describe("reading Studio's site list on Linux", () => {
  it('reads ~/.studio/config.json, the same file as on Windows and macOS', async () => {
    const home = await tmp();
    await put(path.join(home, '.studio/config.json'), JSON.stringify({ version: 2, sites: [{ id: 'a', name: 'Shop', path: '/home/me/Studio/shop', port: 8881 }] }));
    const result = await detectStudioSites({ homeDir: home, env: {}, platform: 'linux' });
    expect(result.sites.map((s) => s.path)).toEqual([path.normalize('/home/me/Studio/shop')]);
  });

  it('falls back to the pre-1.7.7 list in $XDG_CONFIG_HOME/Studio', async () => {
    const home = await tmp();
    const xdg = path.join(home, 'xdg');
    await put(path.join(xdg, 'Studio/appdata-v1.json'), JSON.stringify({ sites: [{ id: 'b', name: 'Blog', path: '/home/me/Studio/blog', port: 8882 }] }));
    const result = await detectStudioSites({ homeDir: home, env: { XDG_CONFIG_HOME: xdg }, platform: 'linux' });
    expect(result.sites.map((s) => s.source)).toEqual(['appdata-v1.json']);
  });

  it('uses ~/.config/Studio when XDG_CONFIG_HOME is not set', async () => {
    const home = await tmp();
    await put(path.join(home, '.config/Studio/appdata-v1.json'), JSON.stringify({ sites: [{ id: 'c', name: 'C', path: '/c', port: 1 }] }));
    const result = await detectStudioSites({ homeDir: home, env: {}, platform: 'linux' });
    expect(result.sites.map((s) => s.id)).toEqual(['c']);
  });
});
