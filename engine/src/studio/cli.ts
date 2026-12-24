import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ShipcoveError, throwIfAborted } from '../errors';
import { envSettingWithName } from '../env';

/**
 * Locating and running the official WordPress Studio CLI (`studio`).
 *
 * Studio ships its CLI as a Node script, `cli/main.mjs`, next to a bundled
 * Node binary in `bin/` (apps/studio/bin/studio-cli.bat and
 * scripts/create-standalone-bundle.ts in github.com/Automattic/studio).
 * The same CLI is on npm as `wp-studio`.
 *
 * We run `node main.mjs ...` directly rather than the .bat/.cmd launchers, so
 * no command line ever passes through cmd.exe and its quoting rules.
 *
 * Places we look, in order:
 *  1. an explicit path the user configured (main.mjs, a launcher, or a folder);
 *  2. $SHIPCOVE_STUDIO_CLI;
 *  3. the launcher the Desktop app recorded in ~/.studio/config.json
 *     (install.desktopCli.launcherPath);
 *  4. Windows: %LOCALAPPDATA%\studio\bin\studio.bat (the Desktop app's proxy),
 *     and %LOCALAPPDATA%\studio\app-<version>\resources (newest version);
 *     macOS: /Applications/Studio.app/Contents/Resources;
 *     Linux: /usr/lib/studio/resources (the .deb), or /opt/Studio/resources
 *     from older .deb layouts;
 *  5. `studio`, `studio.cmd` or `studio.bat` on PATH (standalone install or
 *     `npm i -g wp-studio`). On Linux and macOS the Desktop app's `studio` is a
 *     symlink in ~/.local/bin to its bin/studio-cli.sh, which we follow.
 */

export interface StudioCli {
  /** The Node binary to run main.mjs with. */
  node: string;
  /** Extra environment for that Node binary (ELECTRON_RUN_AS_NODE when we borrow Electron's). */
  nodeEnv: Record<string, string>;
  /** Absolute path to Studio's cli/main.mjs. */
  script: string;
  /** How we found it, for the log. */
  foundVia: string;
}

export interface LocateCliOptions {
  /** Path to main.mjs, a launcher (studio.bat/.cmd/studio-cli.bat), or the folder holding one. */
  override?: string;
  /** Node binary to use when the CLI has no bundled one next to it. */
  nodePath?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homeDir?: string;
  studioConfigDir?: string;
}

export function locateStudioCli(options: LocateCliOptions = {}): StudioCli {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const tried: string[] = [];

  const attempt = (candidate: string | undefined, via: string): StudioCli | undefined => {
    if (!candidate) return undefined;
    tried.push(candidate);
    const script = resolveScript(candidate, platform);
    if (!script) return undefined;
    return { script, ...pickNode(script, platform, options.nodePath), foundVia: via };
  };

  const fromOverride = attempt(options.override, 'configured path');
  if (options.override) {
    if (fromOverride) return fromOverride;
    throw new ShipcoveError(
      'STUDIO_CLI_NOT_FOUND',
      `The configured Studio CLI path ${options.override} does not lead to Studio's cli/main.mjs.`,
    );
  }

  const fromEnv = envSettingWithName('STUDIO_CLI', env);
  const candidates: [string | undefined, string][] = [[fromEnv?.value, fromEnv?.variable ?? 'SHIPCOVE_STUDIO_CLI']];

  const configDir = options.studioConfigDir ?? env.DEV_CONFIG_DIR ?? path.join(options.homeDir ?? os.homedir(), '.studio');
  candidates.push([readDesktopLauncher(path.join(configDir, 'config.json')), 'Studio config (desktopCli)']);

  if (platform === 'win32' && env.LOCALAPPDATA) {
    const studioDir = path.join(env.LOCALAPPDATA, 'studio');
    candidates.push([path.join(studioDir, 'bin', 'studio.bat'), 'Studio Desktop CLI launcher']);
    for (const appDir of newestFirst(listAppDirs(studioDir))) {
      candidates.push([path.join(studioDir, appDir, 'resources', 'cli', 'main.mjs'), `Studio Desktop (${appDir})`]);
    }
  }
  if (platform === 'darwin') {
    candidates.push(['/Applications/Studio.app/Contents/Resources/cli/main.mjs', 'Studio.app']);
  }
  if (platform === 'linux') {
    // electron-installer-debian has used both prefixes (Studio's own postinst probes both).
    for (const dir of ['/usr/lib/studio', '/opt/Studio', '/opt/studio']) {
      candidates.push([path.join(dir, 'resources', 'cli', 'main.mjs'), `Studio Desktop (${dir})`]);
    }
  }

  for (const dir of (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)) {
    for (const name of platform === 'win32' ? ['studio.cmd', 'studio.bat'] : ['studio']) {
      const full = path.join(dir, name);
      if (existsSync(full)) candidates.push([full, `PATH (${full})`]);
    }
  }

  for (const [candidate, via] of candidates) {
    const found = attempt(candidate, via);
    if (found) return found;
  }

  throw new ShipcoveError(
    'STUDIO_CLI_NOT_FOUND',
    "WordPress Studio's command-line tool was not found. In Studio, open Settings and turn on " +
      '"WordPress Studio CLI for terminal", or set its path in Shipcove settings.',
    { details: { tried } },
  );
}

/** Given main.mjs, a launcher or a folder, returns the absolute path to main.mjs. */
function resolveScript(candidate: string, platform: NodeJS.Platform, followLinks = true): string | undefined {
  if (!existsSync(candidate)) return undefined;
  const base = path.basename(candidate).toLowerCase();
  if (base.endsWith('.mjs')) return path.resolve(candidate);

  const dirCandidates: string[] = [];
  let launcherDir = path.dirname(candidate);
  if (!/\.(bat|cmd|sh)$/i.test(base) && base !== 'studio') {
    // A folder: the bundle root, its bin/, or a resources folder.
    dirCandidates.push(path.join(candidate, 'cli', 'main.mjs'), path.join(candidate, '..', 'cli', 'main.mjs'));
    dirCandidates.push(path.join(candidate, 'resources', 'cli', 'main.mjs'));
    launcherDir = candidate;
  }

  if (base === 'studio.bat') {
    // The Desktop app's proxy: `"%~dp0\<relative path to studio-cli.bat>" %*`.
    const target = readProxyBatTarget(candidate);
    if (target) dirCandidates.push(path.join(path.dirname(target), '..', 'cli', 'main.mjs'));
  }
  // Launcher layout: bin/<launcher> next to bin/node, with cli/main.mjs one level up.
  dirCandidates.push(path.join(launcherDir, '..', 'cli', 'main.mjs'));
  dirCandidates.push(path.join(launcherDir, '..', 'dist', 'cli', 'main.mjs'));
  // npm global install: <prefix>/studio(.cmd) and <prefix>/node_modules/wp-studio/dist/cli/main.mjs
  // (POSIX puts the symlink in <prefix>/bin and the package in <prefix>/lib/node_modules).
  dirCandidates.push(path.join(launcherDir, 'node_modules', 'wp-studio', 'dist', 'cli', 'main.mjs'));
  dirCandidates.push(path.join(launcherDir, '..', 'lib', 'node_modules', 'wp-studio', 'dist', 'cli', 'main.mjs'));

  if (platform !== 'win32' && base === 'studio' && followLinks) {
    // A symlink straight to main.mjs (npm on POSIX), or the Desktop app's
    // ~/.local/bin/studio -> <resources>/bin/studio-cli.sh (Linux, macOS).
    try {
      const real = realpathSync(candidate);
      if (real.endsWith('.mjs')) return real;
      if (real !== path.resolve(candidate)) {
        const viaTarget = resolveScript(real, platform, false);
        if (viaTarget) return viaTarget;
      }
    } catch {
      // fall through
    }
  }

  return dirCandidates.map((p) => path.resolve(p)).find((p) => existsSync(p));
}

function readProxyBatTarget(batFile: string): string | undefined {
  try {
    const content = readFileSync(batFile, 'utf8');
    const match = /"%~dp0\\?([^"]+)"/i.exec(content);
    if (!match?.[1]) return undefined;
    return path.resolve(path.dirname(batFile), match[1].replace(/\\/g, path.sep));
  } catch {
    return undefined;
  }
}

function pickNode(
  script: string,
  platform: NodeJS.Platform,
  nodePath: string | undefined,
): Pick<StudioCli, 'node' | 'nodeEnv'> {
  const bundled = path.join(path.dirname(script), '..', 'bin', platform === 'win32' ? 'node.exe' : 'node');
  if (existsSync(bundled)) return { node: path.resolve(bundled), nodeEnv: {} };
  if (nodePath) return { node: nodePath, nodeEnv: {} };
  if (process.versions.electron) {
    // Electron's own binary runs as plain Node with this variable set.
    return { node: process.execPath, nodeEnv: { ELECTRON_RUN_AS_NODE: '1' } };
  }
  return { node: process.execPath, nodeEnv: {} };
}

function readDesktopLauncher(configFile: string): string | undefined {
  try {
    const raw = JSON.parse(readFileSync(configFile, 'utf8')) as { install?: { desktopCli?: { launcherPath?: unknown } } };
    const launcher = raw.install?.desktopCli?.launcherPath;
    return typeof launcher === 'string' ? launcher : undefined;
  } catch {
    return undefined;
  }
}

function listAppDirs(studioDir: string): string[] {
  try {
    return readdirSync(studioDir).filter((name) => /^app-\d+(\.\d+)*/.test(name));
  } catch {
    return [];
  }
}

function newestFirst(appDirs: string[]): string[] {
  const version = (name: string) => name.replace(/^app-/, '').split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
  return [...appDirs].sort((a, b) => {
    const va = version(a);
    const vb = version(b);
    for (let i = 0; i < Math.max(va.length, vb.length); i++) {
      const diff = (vb[i] ?? 0) - (va[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return 0;
  });
}

export interface RunCliOptions {
  cwd?: string;
  signal?: AbortSignal;
  /** Kill the process after this long. Default 30 minutes; big databases take a while. */
  timeoutMs?: number;
  onLine?: (line: string, stream: 'stdout' | 'stderr') => void;
  env?: NodeJS.ProcessEnv;
  /**
   * Once the process has started, wait for it to exit on its own instead of
   * killing it when `signal` aborts or `timeoutMs` passes. Use it for a step
   * that must not be cut off mid-write (a database import): the timeout is not
   * armed at all, and an abort only records that a stop was requested.
   */
  waitForExit?: boolean;
  /** Called when `signal` aborts while `waitForExit` is set. */
  onAbort?: () => void;
}

export interface RunCliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  /** True when the caller asked to stop and the process was left to finish. */
  aborted: boolean;
}

/** Runs `node main.mjs <args>` with no shell. Output is streamed line by line. */
export function runStudioCli(cli: StudioCli, args: string[], options: RunCliOptions = {}): Promise<RunCliResult> {
  throwIfAborted(options.signal);
  return new Promise((resolve, reject) => {
    const child = spawn(cli.node, [cli.script, ...args], {
      cwd: options.cwd,
      env: {
        ...(options.env ?? process.env),
        ...cli.nodeEnv,
        // Plain, line-based output instead of spinners.
        CI: '1',
        NO_COLOR: '1',
        FORCE_COLOR: '0',
      },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const buffers = { stdout: '', stderr: '' };
    const feed = (stream: 'stdout' | 'stderr', chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (stream === 'stdout') stdout += text;
      else stderr += text;
      // Keep only the tail in memory if a command is very chatty.
      if (stdout.length > 4_000_000) stdout = stdout.slice(-2_000_000);
      if (stderr.length > 4_000_000) stderr = stderr.slice(-2_000_000);
      buffers[stream] += text;
      const lines = buffers[stream].split(/\r?\n|\r/);
      buffers[stream] = lines.pop() ?? '';
      for (const line of lines) {
        const clean = stripAnsi(line).trim();
        if (clean) options.onLine?.(clean, stream);
      }
    };
    child.stdout.on('data', (chunk: Buffer) => feed('stdout', chunk));
    child.stderr.on('data', (chunk: Buffer) => feed('stderr', chunk));

    let aborted = false;
    // With waitForExit, the caller is not allowed to cut the process off, so no
    // kill timer is armed and the abort only records that a stop was requested.
    const timeout = options.waitForExit
      ? undefined
      : setTimeout(() => {
          child.kill();
          reject(new ShipcoveError('TIMEOUT', `The Studio CLI did not finish within ${Math.round((options.timeoutMs ?? 0) / 1000)} seconds.`));
        }, options.timeoutMs ?? 30 * 60_000);

    const onAbort = () => {
      if (options.waitForExit) {
        aborted = true;
        options.onAbort?.();
        return;
      }
      child.kill();
      reject(new ShipcoveError('CANCELLED', 'The operation was cancelled.'));
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    child.on('error', (error) => {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', onAbort);
      reject(new ShipcoveError('STUDIO_CLI_NOT_FOUND', `Could not start the Studio CLI: ${error.message}`, { cause: error }));
    });
    child.on('close', (code) => {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', onAbort);
      for (const stream of ['stdout', 'stderr'] as const) {
        const rest = stripAnsi(buffers[stream]).trim();
        if (rest) options.onLine?.(rest, stream);
      }
      resolve({ exitCode: code ?? 1, stdout, stderr, aborted });
    });
  });
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;
export function stripAnsi(text: string): string {
  return text.replace(ANSI, '');
}
