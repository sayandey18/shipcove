#!/usr/bin/env node
/**
 * A small command-line front end to the engine, for testing and scripting.
 * The secret is never accepted as a command-line argument (it would land in
 * shell history and process lists): pass the connection string in the
 * SHIPCOVE_CONNECTION environment variable, or with --connection-stdin.
 */
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ShipcoveError, isShipcoveError } from './errors';
import { envSetting } from './env';
import { EventBus, type EngineEvent } from './events';
import { detectStudioSites, findSite, inspectSite, type StudioSite } from './studio/detect';
import { buildPackage, formatBytes } from './package/builder';
import { verifyPackage } from './package/verify';
import { parseConnectionString, type SiteConnection } from './http/connection';
import { connect, deploy, history, rollback, resume, cancelDeployment } from './deploy/orchestrator';
import { KEEP_GROUPS, keepTablesFor } from './deploy/keep';
import { liveTreeFromJson, liveTreeToJson } from './deploy/live-tree';
import { pullSite, restorePull } from './pull/pull';
import os from 'node:os';
import type { DbExportStrategy } from './studio/export-db';
import { ENGINE_VERSION } from './version';

const HELP = `shipcove-engine ${ENGINE_VERSION}

Usage: shipcove-engine <command> [options]

Studio
  sites                         List WordPress Studio sites on this computer
  inspect <site>                Show what Shipcove sees in one site (name, id or folder)
  build <site> [--out file]     Build a deployment package without uploading it
  verify <package.zip>          Check a package the way the server will

Live site (needs SHIPCOVE_CONNECTION or --connection-stdin)
  status                        Check the connection and show the server's limits
  deploy <site>                 Build, upload and apply a deployment
  deploy --package <file>       Upload and apply a package built earlier
  history                       Show the server's deployment history
  rollback <deployment-id>      Restore the site to how it was before that deployment
  resume <deployment-id>        Continue an interrupted deployment [--package file]
  cancel <deployment-id>        Cancel a deployment that has not started applying
  pull <site>                   Replace a Studio site with the live site (keeps a copy first)
  restore-pull <copy-folder>    Put a Studio site back from the copy a pull kept

Options
  --studio-config <file>        Studio's config.json (default: ~/.studio/config.json)
  --studio-cli <path>           Studio CLI (studio.bat, studio.cmd or main.mjs)
  --db <auto|studio-cli|converter>  How to export the database (default auto)
  --exclude <pattern>           Leave out matching files (gitignore syntax; repeatable)
  --files-only                  Publish wp-content only; leave the live database as it is
  --database-only               Publish the database only; leave the live folders as they are
  --preserve-users              Keep the live site's users instead of the local ones
  --keep <groups>               Keep these from the live site: comments, orders, forms (comma-separated)
  --keep-package                Keep the package file after deploying
  --no-uploads                  pull: leave the live uploads folder on the server
  --backup-dir <folder>         pull: where to keep the copy (default ~/Shipcove backups)
  --live-tree <file>            Remember what each deploy put on the live site in this
                                file, and send only changed files next time
  --connection-stdin            Read the connection string from standard input
  --allow-insecure              Allow http://localhost test servers
  --json                        Print events as JSON lines
  --verbose                     Show debug lines
`;

/** "comments,orders" → ['comments', 'orders'], refusing names that are not groups. */
function parseKeep(value: string | undefined): string[] {
  if (!value) return [];
  const ids = value.split(',').map((x) => x.trim()).filter(Boolean);
  const known = KEEP_GROUPS.map((g) => g.id as string);
  const unknown = ids.filter((id) => !known.includes(id));
  if (unknown.length) throw new ShipcoveError('CONFIG_INVALID', `--keep takes ${known.join(', ')}; not ${unknown.join(', ')}.`);
  return ids;
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      'studio-config': { type: 'string' },
      'studio-cli': { type: 'string' },
      db: { type: 'string' },
      exclude: { type: 'string', multiple: true },
      out: { type: 'string' },
      package: { type: 'string' },
      'preserve-users': { type: 'boolean' },
      'files-only': { type: 'boolean' },
      'database-only': { type: 'boolean' },
      keep: { type: 'string' },
      'keep-package': { type: 'boolean' },
      'live-tree': { type: 'string' },
      'no-uploads': { type: 'boolean' },
      'backup-dir': { type: 'string' },
      'connection-stdin': { type: 'boolean' },
      'allow-insecure': { type: 'boolean' },
      json: { type: 'boolean' },
      verbose: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean' },
    },
  });
  const [command, arg] = positionals;
  if (values.version) {
    console.log(ENGINE_VERSION);
    return 0;
  }
  if (values.help || !command) {
    console.log(HELP);
    return command || values.help ? 0 : 1;
  }

  const controller = new AbortController();
  process.once('SIGINT', () => {
    process.stderr.write('\nStopping… (press Ctrl+C again to force)\n');
    controller.abort();
    process.once('SIGINT', () => process.exit(130));
  });
  const signal = controller.signal;
  const bus = new EventBus();
  bus.on(values.json ? (e) => console.log(JSON.stringify(e)) : printer(values.verbose ?? false));
  const allowInsecure = values['allow-insecure'] ?? false;
  const dbStrategy = parseStrategy(values.db);
  const cli = values['studio-cli'] ? { override: values['studio-cli'] } : undefined;
  const studioOptions = values['studio-config'] ? { configFile: values['studio-config'] } : {};

  const resolveSite = async (ref: string | undefined): Promise<StudioSite> => {
    if (!ref) throw new ShipcoveError('CONFIG_INVALID', 'Name a Studio site (its name, id or folder).');
    try {
      return await findSite(ref, studioOptions);
    } catch (error) {
      if (!isShipcoveError(error) || error.code !== 'SITE_NOT_FOUND') throw error;
    }
    // Allow a plain folder that Studio does not list (for example a copied site).
    const folder = path.resolve(ref);
    const inspection = await inspectSite(folder);
    if (inspection.isWordPress) {
      return {
        id: folder,
        name: path.basename(folder),
        path: folder,
        port: undefined,
        phpVersion: undefined,
        localUrl: undefined,
        customDomain: undefined,
        source: 'override',
      };
    }
    throw new ShipcoveError('SITE_NOT_FOUND', `No Studio site called "${ref}". Run "shipcove-engine sites" to list them.`);
  };
  const connection = (): SiteConnection => readConnection(values['connection-stdin'] ?? false, allowInsecure);
  /** What every command that talks to the live site needs. Reads the connection string when called. */
  const live = () => ({ connection: connection(), client: { allowInsecure }, bus, signal });
  const buildOptions = {
    ...(dbStrategy ? { dbStrategy } : {}),
    ...(cli ? { cli } : {}),
    ...(values.exclude ? { excludePatterns: values.exclude } : {}),
  };

  switch (command) {
    case 'sites': {
      const detected = await detectStudioSites(studioOptions);
      if (values.json) {
        console.log(JSON.stringify(detected, null, 2));
      } else if (detected.sites.length === 0) {
        const looked = detected.searched.map((s) => `${s.file}${s.found ? '' : ' (not found)'}${s.note ? ` (${s.note})` : ''}`);
        console.log(`No Studio sites found. Looked in:\n  ${looked.join('\n  ')}`);
      } else {
        for (const site of detected.sites) console.log(`${site.name}\t${site.localUrl ?? ''}\t${site.path}`);
      }
      return 0;
    }
    case 'inspect': {
      const site = await resolveSite(arg);
      console.log(JSON.stringify({ site, inspection: await inspectSite(site.path) }, null, 2));
      return 0;
    }
    case 'build': {
      const site = await resolveSite(arg);
      const out = path.resolve(values.out ?? `${site.name.replace(/[^\w.-]+/g, '-')}-${Date.now()}.zip`);
      if (values['files-only'] && values['database-only']) throw new ShipcoveError('CONFIG_INVALID', 'Use --files-only or --database-only, not both.');
      const scope = values['files-only'] ? 'files' : values['database-only'] ? 'database' : 'full';
      const built = await buildPackage({ ...buildOptions, site, outFile: out, scope, bus, signal });
      console.log(`Package: ${built.file}\nSize: ${formatBytes(built.bytes)}\nSHA-256: ${built.sha256}`);
      for (const warning of built.warnings) console.log(`Warning: ${warning}`);
      return 0;
    }
    case 'verify': {
      if (!arg) throw new ShipcoveError('CONFIG_INVALID', 'Give the package file to check.');
      const result = await verifyPackage(path.resolve(arg), { deep: true });
      console.log(`Valid package: ${result.entries} entries, ${formatBytes(result.uncompressedBytes)} unpacked, from ${result.manifest.sourceUrl}`);
      return 0;
    }
    case 'status': {
      const { status } = await connect(live());
      console.log(JSON.stringify(status, null, 2));
      return 0;
    }
    case 'deploy': {
      const target = live();
      const source = values.package
        ? { packageFile: path.resolve(values.package) }
        : { site: await resolveSite(arg), build: buildOptions };
      if (values['files-only'] && values['database-only']) throw new ShipcoveError('CONFIG_INVALID', 'Use --files-only or --database-only, not both.');
      const treeFile = values['live-tree'] ? path.resolve(values['live-tree']) : undefined;
      const liveTree = treeFile ? liveTreeFromJson(await readFile(treeFile, 'utf8').then((t) => JSON.parse(t) as unknown, () => undefined)) : undefined;
      const result = await deploy({
        ...target,
        ...source,
        ...(liveTree?.size ? { liveTree } : {}),
        scope: values['files-only'] ? 'files' : values['database-only'] ? 'database' : 'full',
        preserveUsers: values['preserve-users'] ?? false,
        keepTables: keepTablesFor(parseKeep(values.keep)),
        keepPackage: values['keep-package'] ?? false,
        onDeploymentCreated: (id) => bus.log('info', `Deployment id: ${id}`),
      });
      console.log(`Published ${result.sourceUrl} to ${result.targetUrl} (deployment ${result.deploymentId}, ${Math.round(result.durationMs / 1000)} s).`);
      if (result.package.file) console.log(`Package kept at ${result.package.file}`);
      if (result.reused.files > 0) console.log(`Sent only changed files; ${result.reused.files} unchanged files were reused from the live site.`);
      if (treeFile && result.liveTree) await writeFile(treeFile, JSON.stringify(liveTreeToJson(result.liveTree)) + '\n', 'utf8');
      return 0;
    }
    case 'pull': {
      const site = await resolveSite(arg);
      const result = await pullSite({
        ...live(),
        site: { path: site.path, localUrl: site.localUrl, name: site.name },
        uploads: !values['no-uploads'],
        backupRoot: path.resolve(values['backup-dir'] ?? path.join(os.homedir(), 'Shipcove backups')),
        ...(buildOptions.cli ? { cli: buildOptions.cli } : {}),
      });
      console.log(`Pulled ${result.sourceUrl} into ${site.name ?? site.path}: ${result.files} files, ${result.tables} tables.`);
      console.log(`The Studio site as it was before is kept in ${result.backupDir} (restore-pull puts it back).`);
      return 0;
    }
    case 'restore-pull': {
      if (!arg) throw new ShipcoveError('CONFIG_INVALID', 'Give the folder of the copy to put back.');
      await restorePull(path.resolve(arg));
      console.log('The Studio site is back as it was before the pull.');
      return 0;
    }
    case 'history': {
      const list = await history(live());
      if (values.json) console.log(JSON.stringify(list, null, 2));
      else for (const job of list.items) console.log(`${job.id}\t${job.kind}\t${job.status}\t${job.createdAt ?? ''}\t${job.error ?? ''}`);
      return 0;
    }
    case 'rollback': {
      if (!arg) throw new ShipcoveError('CONFIG_INVALID', 'Give the id of the deployment to roll back.');
      const result = await rollback({ ...live(), deploymentId: arg });
      console.log(`Rolled back (rollback job ${result.rollbackId}).`);
      return 0;
    }
    case 'resume': {
      if (!arg) throw new ShipcoveError('CONFIG_INVALID', 'Give the id of the deployment to resume.');
      const result = await resume({
        ...live(),
        deploymentId: arg,
        ...(values.package ? { packageFile: path.resolve(values.package) } : {}),
      });
      console.log(`Job ${result.job.id} ${result.final.status}.`);
      return 0;
    }
    case 'cancel': {
      if (!arg) throw new ShipcoveError('CONFIG_INVALID', 'Give the id of the deployment to cancel.');
      const job = await cancelDeployment({ ...live(), deploymentId: arg });
      console.log(`Deployment ${job.id} is now ${job.status}.`);
      return 0;
    }
    default:
      console.error(`Unknown command "${command}".\n`);
      console.log(HELP);
      return 1;
  }
}

function parseStrategy(value: string | undefined): DbExportStrategy | undefined {
  if (value === undefined) return undefined;
  if (value === 'auto' || value === 'studio-cli' || value === 'converter') return value;
  throw new ShipcoveError('CONFIG_INVALID', '--db must be auto, studio-cli or converter.');
}

function readConnection(fromStdin: boolean, allowInsecure: boolean): SiteConnection {
  const text = fromStdin ? readFileSync(0, 'utf8') : envSetting('CONNECTION');
  if (!text || !text.trim()) {
    throw new ShipcoveError(
      'CONFIG_INVALID',
      'No connection string. Set SHIPCOVE_CONNECTION to the "shipcove1.…" string from Settings → Shipcove, or pipe it in with --connection-stdin.',
    );
  }
  return parseConnectionString(text, { allowInsecure });
}

function printer(verbose: boolean): (event: EngineEvent) => void {
  let lastProgress = 0;
  return (event) => {
    switch (event.type) {
      case 'phase':
        if (event.status !== 'skipped') console.error(`${event.status === 'start' ? '→' : '✓'} ${event.message}`);
        break;
      case 'progress': {
        const now = Date.now();
        if (now - lastProgress < 1000 && event.current < event.total) return;
        lastProgress = now;
        const pct = event.total > 0 ? Math.floor((event.current / event.total) * 100) : 0;
        const amount = event.unit === 'bytes' ? `${formatBytes(event.current)} of ${formatBytes(event.total)}` : `${pct}%`;
        console.error(`  ${amount}${event.message ? ` ${event.message}` : ''}`);
        break;
      }
      case 'log':
        if (event.level !== 'debug' || verbose) console.error(`  [${event.level}] ${event.message}`);
        break;
      case 'step':
        if (event.status !== 'done') console.error(`  ${event.status === 'running' ? '…' : '✗'} ${event.message}`);
        break;
      case 'error':
        // Printed once by main() below.
        break;
    }
  };
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    if (isShipcoveError(error)) {
      console.error(`Error (${error.code}): ${error.message}`);
      const id = error.details?.deploymentId;
      if (typeof id === 'string') console.error(`Deployment id: ${id}`);
    } else {
      console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    }
    process.exitCode = 1;
  },
);
