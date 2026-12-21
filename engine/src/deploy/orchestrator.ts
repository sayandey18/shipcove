import { setTimeout as sleep } from 'node:timers/promises';
import { stat } from 'node:fs/promises';
import { ShipcoveError, isShipcoveError, throwIfAborted, toShipcoveError } from '../errors';
import { EventBus, withEvents, type EngineEvent, type LogLevel, type Phase } from '../events';
import { ShipcoveClient, type ClientOptions } from '../http/client';
import type { SiteConnection } from '../http/connection';
import { DELTA_STALE_ERROR, PROTOCOL_VERSION, type ApplyResponse, type Job, type PublishScope, type ServerStatus } from '../http/types';
import { buildPackage, formatBytes, type BuildPackageOptions, type BuiltPackage } from '../package/builder';
import type { PackageManifest } from '../package/manifest';
import { DEFAULT_LIMITS, verifyPackage, type PackageLimits } from '../package/verify';
import { sha256File } from '../package/zip';
import { expectedChunks, uploadChunks } from './uploader';

/** Steps after which production has been changed; a cancel is not honoured from here on. */
const POINT_OF_NO_RETURN = new Set(['swap', 'cleanup']);

const STEP_LABELS: Record<string, string> = {
  preflight: 'Checking the package and the server',
  extract: 'Unpacking files into a staging folder',
  db_import: 'Importing the database into temporary tables',
  db_prepare: 'Preparing the imported database',
  db_replace: 'Replacing the local address with the live address',
  backup_db: 'Backing up the live database',
  swap: 'Switching the live site to the new version',
  cleanup: 'Cleaning up',
};

export interface ConnectOptions {
  connection: SiteConnection;
  client?: ClientOptions;
  bus?: EventBus;
  /** Shortcut for bus.on(): receives every progress, log, step and error event. */
  onEvent?: (event: EngineEvent) => void;
  signal?: AbortSignal;
}

export interface DeployOptions extends ConnectOptions {
  /** Build a fresh package from this Studio site... */
  site?: BuildPackageOptions['site'];
  /** ...or upload a package that was built earlier. */
  packageFile?: string;
  build?: Omit<BuildPackageOptions, 'site' | 'bus' | 'signal' | 'limits' | 'maxSqlStatementBytes' | 'scope'>;
  /**
   * What to replace on the live site: `full` (default), `files` (the wp-content
   * folders only; the live database stays as it is; needs Shipcove Receiver
   * 1.3.0) or `database` (the database only; the live folders stay as they are).
   * Applies to a package built here; a package file says for itself.
   */
  scope?: PublishScope;
  /** Keep the production users and usermeta tables (PROTOCOL.md §6.4). Default false. */
  preserveUsers?: boolean;
  /**
   * Tables (names without the prefix) to keep from production instead of the
   * package's, such as `keepTablesFor(['comments'])` (PROTOCOL.md §6.6). Needs
   * Shipcove Receiver 1.2.0 or newer.
   */
  keepTables?: string[];
  /**
   * What the live site has, path (`wp-content/...`) to SHA-256, from the
   * result of the last publish from this computer (`DeployResult.liveTree`).
   * With it, files that have not changed are not uploaded again; the server
   * copies them from the live site and checks each one. Used only with a
   * Studio site, a plugin that has the `delta-upload` capability (1.3.0), and
   * a publish that sends files. If any of those files changed on the live
   * site, the server stops before changing anything and the engine sends
   * every file instead, in a second deployment.
   */
  liveTree?: ReadonlyMap<string, string>;
  /** Keep the built package on disk after the deployment. Default false. */
  keepPackage?: boolean;
  /** Called with the deployment id as soon as the server has created it. */
  onDeploymentCreated?: (id: string) => void;
}

export interface DeployResult {
  deploymentId: string;
  job: Job;
  status: 'completed';
  sourceUrl: string;
  targetUrl: string | undefined;
  package: { file: string | undefined; sha256: string; bytes: number };
  /**
   * What the live site has now in wp-content, as far as this computer knows:
   * the files this publish put there, plus the earlier `liveTree` entries for
   * folders it left alone. Pass it as `liveTree` to the next publish. Missing
   * when a package file was published.
   */
  liveTree?: Map<string, string>;
  /** Files that were not uploaded because the live site already had them. */
  reused: { files: number; bytes: number };
  /** True when a publish of changed files only had to be sent again in full. */
  sentEverythingAgain: boolean;
  warnings: string[];
  durationMs: number;
}

export interface RunJobResult {
  job: Job;
  final: ApplyResponse;
}

/** Opens a client and checks that the receiver speaks our protocol. */
export async function connect(options: ConnectOptions): Promise<{ client: ShipcoveClient; status: ServerStatus }> {
  const bus = options.bus ?? new EventBus();
  if (!options.bus && options.onEvent) bus.on(options.onEvent);
  bus.redactor.add(options.connection.secret);
  bus.phase('connect', 'start', `Connecting to ${options.connection.url}`);
  const client = new ShipcoveClient(options.connection, {
    ...options.client,
    redactor: bus.redactor,
    log: (level, message) => {
      options.client?.log?.(level, message);
      bus.log(level, message, 'connect');
    },
  });
  const status = await client.status(options.signal);
  checkServerStatus(status);
  if (!status.https) {
    bus.log('warn', 'The server reports that this request did not arrive over HTTPS. Only use this for local testing.', 'connect');
  }
  bus.phase(
    'connect',
    'done',
    `Connected to ${status.siteUrl}: Shipcove Receiver ${status.pluginVersion}, WordPress ${status.wpVersion}, PHP ${status.phpVersion}`,
  );
  return { client, status };
}

export function checkServerStatus(status: ServerStatus): void {
  if (!status || typeof status !== 'object' || status.plugin !== 'shipcove-receiver') {
    throw new ShipcoveError('PROTOCOL_MISMATCH', 'The site answered, but not as the Shipcove Receiver plugin.');
  }
  if (status.protocol !== PROTOCOL_VERSION) {
    throw new ShipcoveError(
      'PROTOCOL_MISMATCH',
      `The plugin speaks protocol version ${status.protocol}, this app speaks version ${PROTOCOL_VERSION}. Update whichever is older.`,
    );
  }
  const limits = status.limits;
  if (!limits || !(limits.chunkSize > 0) || !(limits.maxPackageBytes > 0)) {
    throw new ShipcoveError('PROTOCOL_MISMATCH', 'The plugin did not report its upload limits.');
  }
  if (!Array.isArray(status.capabilities) || !status.capabilities.includes('chunked-upload')) {
    throw new ShipcoveError('PROTOCOL_MISMATCH', 'The plugin does not support chunked uploads.');
  }
}

/**
 * Refuses keepTables before anything is built when the plugin can't honour it
 * (an older plugin would quietly replace the tables) or when it names tables
 * that point at user accounts without keeping the users.
 */
export function checkKeepTables(keepTables: readonly string[], preserveUsers: boolean, status: Pick<ServerStatus, 'capabilities' | 'pluginVersion'>): void {
  if (keepTables.length === 0) return;
  if (!status.capabilities.includes('keep-tables')) {
    throw new ShipcoveError(
      'PROTOCOL_MISMATCH',
      `Keeping comments, orders or form entries from the live site needs Shipcove Receiver 1.2.0 or newer; this site has ${status.pluginVersion}. Update the plugin, or publish without keeping them.`,
    );
  }
  if (!preserveUsers && keepTables.some((t) => NEEDS_USERS.has(t))) {
    throw new ShipcoveError('CONFIG_INVALID', "Keeping orders from the live site also needs \"Keep production's user accounts\", because orders point at customer accounts.");
  }
}

const NEEDS_USERS = new Set(['wc_orders', 'wc_customer_lookup', 'woocommerce_payment_tokens']);

/** The Receiver plugin version that can publish files only. */
export const FILES_ONLY_MIN_RECEIVER = '1.3.0';

/**
 * Refuses a files-only publish before anything is built when the plugin can't
 * take a package without a database (an older plugin would turn it down after
 * the upload), and live data to keep, which only a database publish can keep.
 */
export function checkScope(scope: PublishScope, keepTables: readonly string[], status: Pick<ServerStatus, 'capabilities' | 'pluginVersion'>): void {
  if (scope !== 'files') return;
  if (!status.capabilities.includes('files-only')) {
    throw new ShipcoveError(
      'PROTOCOL_MISMATCH',
      `Publishing files only needs Shipcove Receiver ${FILES_ONLY_MIN_RECEIVER} or newer; this site has ${status.pluginVersion}. Update the plugin, or publish the whole site.`,
    );
  }
  if (keepTables.length > 0) {
    throw new ShipcoveError('CONFIG_INVALID', 'A files-only publish leaves the live database as it is, so there is no live data to keep; turn the keep switches off.');
  }
}

/** The Receiver plugin version that can take a package of changed files only. */
export const DELTA_UPLOAD_MIN_RECEIVER = '1.3.0';

/** Whether a publish can send only changed files to this server. */
export function canSendChangedOnly(status: Pick<ServerStatus, 'capabilities'>, scope: PublishScope, liveTree: ReadonlyMap<string, string> | undefined): boolean {
  return scope !== 'database' && !!liveTree && liveTree.size > 0 && status.capabilities.includes('delta-upload');
}

/**
 * What the live site has after a publish: the published files, plus the
 * earlier entries for folders the publish did not replace (a publish replaces
 * each top wp-content folder it has files in, and wp-content/index.php).
 */
export function mergeLiveTree(
  previous: ReadonlyMap<string, string> | undefined,
  published: ReadonlyMap<string, string>,
  scope: PublishScope,
): Map<string, string> {
  if (scope === 'database') return new Map(previous ?? []);
  const replaced = new Set([...published.keys()].map(topOf));
  const out = new Map<string, string>();
  for (const [p, sha] of previous ?? []) if (!replaced.has(topOf(p))) out.set(p, sha);
  for (const [p, sha] of published) out.set(p, sha);
  return out;
}

/** `themes` for wp-content/themes/..., the file's own path for a file directly in wp-content. */
function topOf(archivePath: string): string {
  const parts = archivePath.split('/');
  return parts.length > 2 ? (parts[1] as string) : archivePath;
}

export function limitsFromStatus(status: ServerStatus): PackageLimits {
  return {
    maxPackageBytes: status.limits.maxPackageBytes || DEFAULT_LIMITS.maxPackageBytes,
    maxUncompressedBytes: status.limits.maxUncompressedBytes || DEFAULT_LIMITS.maxUncompressedBytes,
    maxEntries: status.limits.maxEntries || DEFAULT_LIMITS.maxEntries,
    maxRatio: DEFAULT_LIMITS.maxRatio,
  };
}

/**
 * Publishes a Studio site (or a package built earlier) to a site running the
 * Shipcove Receiver: build → upload → finalize → apply until done. Resolves only
 * when the server reports the job `completed`; every other outcome throws a
 * ShipcoveError whose `details.deploymentId` names the job on the server.
 */
export async function deploy(options: DeployOptions): Promise<DeployResult> {
  return withEvents(options, (bus) => deployWith(options, bus));
}

async function deployWith(options: DeployOptions, bus: EventBus): Promise<DeployResult> {
  const started = Date.now();
  if (!options.site === !options.packageFile) {
    throw new ShipcoveError('CONFIG_INVALID', 'Give either a Studio site or a package file to deploy, not both.');
  }

  const { client, status } = await connect({ ...options, bus });
  if (status.activeJob) {
    throw new ShipcoveError(
      'BUSY',
      `Another ${status.activeJob.kind} (${status.activeJob.id}) is ${status.activeJob.status} on this site. Let it finish, or cancel it first.`,
      { details: { activeJob: status.activeJob } },
    );
  }
  if (status.maintenance) bus.log('warn', 'The site is currently in maintenance mode.', 'connect');
  const keepTables = options.keepTables ?? [];
  const requestedScope = options.packageFile ? 'full' : (options.scope ?? 'full');
  checkScope(requestedScope, keepTables, status);
  checkKeepTables(keepTables, options.preserveUsers ?? false, status);
  const limits = limitsFromStatus(status);

  const tryChangedOnly = !!options.site && canSendChangedOnly(status, requestedScope, options.liveTree);
  if (options.site && options.liveTree?.size && requestedScope !== 'database' && !status.capabilities.includes('delta-upload')) {
    bus.log('info', `Sending every file: sending only changed files needs Shipcove Receiver ${DELTA_UPLOAD_MIN_RECEIVER} or newer; this site has ${status.pluginVersion}.`, 'connect');
  }
  const warnings: string[] = [];
  let sentEverythingAgain = false;
  for (let attempt = 0; ; attempt += 1) {
    const changedOnly = tryChangedOnly && attempt === 0;
    const outcome = await deployOnce({ options, bus, client, status, limits, keepTables, requestedScope, changedOnly, warnings, started });
    if (outcome.kind === 'done') return { ...outcome.result, sentEverythingAgain };
    // A file the package reused changed on the live site; nothing was changed there. Send everything.
    sentEverythingAgain = true;
    bus.log('warn', 'Some files on the live site changed since the last publish from this computer, so Shipcove is sending every file this time. Nothing on the live site was changed by the first try.', 'apply');
  }
}

type AttemptOutcome = { kind: 'done'; result: Omit<DeployResult, 'sentEverythingAgain'> } | { kind: 'stale' };

/** One build, upload and apply. Says `stale` only when a changed-files publish found a live file that differs. */
async function deployOnce(args: {
  options: DeployOptions;
  bus: EventBus;
  client: ShipcoveClient;
  status: ServerStatus;
  limits: PackageLimits;
  keepTables: string[];
  requestedScope: PublishScope;
  changedOnly: boolean;
  warnings: string[];
  started: number;
}): Promise<AttemptOutcome> {
  const { options, bus, client, status, limits, keepTables, requestedScope, changedOnly, warnings, started } = args;
  const signal = options.signal;
  // 1. The package.
  let built: BuiltPackage | undefined;
  let file: string;
  let sha256: string;
  let bytes: number;
  let manifest: PackageManifest;
  if (options.site) {
    built = await buildPackage({
      ...options.build,
      site: options.site,
      scope: requestedScope,
      ...(changedOnly && options.liveTree ? { reuseFrom: options.liveTree } : {}),
      bus,
      limits,
      maxSqlStatementBytes: status.limits.maxSqlStatementBytes,
      ...(signal ? { signal } : {}),
    });
    ({ file, sha256, bytes, manifest } = built);
    warnings.push(...built.warnings);
  } else {
    file = options.packageFile as string;
    bus.phase('verify-package', 'start', `Checking ${file}`);
    bytes = (await stat(file)).size;
    const verified = await verifyPackage(file, { limits, deep: true, packageBytes: bytes });
    manifest = verified.manifest;
    ({ sha256 } = await sha256File(file, signal));
    bus.phase('verify-package', 'done', `Package is valid: ${verified.entries} entries, ${formatBytes(bytes)}`);
    if (!manifest.db) checkScope('files', keepTables, status);
  }
  // What the package replaces decides the server's steps (PROTOCOL.md §3.5).
  const scope: PublishScope = !manifest.db ? 'files' : manifest.files.count === 0 ? 'database' : 'full';

  let deploymentId: string | undefined;
  try {
    if (bytes > status.limits.maxPackageBytes) {
      throw new ShipcoveError(
        'PACKAGE_TOO_LARGE',
        `The package is ${formatBytes(bytes)}, but the site accepts at most ${formatBytes(status.limits.maxPackageBytes)}.`,
      );
    }
    if (status.diskFreeBytes !== null && status.diskFreeBytes < bytes * 3) {
      bus.log(
        'warn',
        `The server reports ${formatBytes(status.diskFreeBytes)} free; the upload, unpacked files and backup may need more than that.`,
        'init',
      );
    }

    // 2. Create the deployment.
    bus.phase('init', 'start', 'Creating the deployment on the server');
    const created = await client.createDeployment(
      {
        manifest,
        totalSize: bytes,
        sha256,
        // Users and kept tables are about the database, which a files-only publish leaves alone.
        options: scope === 'files' ? { preserveUsers: false } : { preserveUsers: options.preserveUsers ?? false, ...(keepTables.length ? { keepTables } : {}) },
      },
      signal,
    );
    deploymentId = created.id;
    options.onDeploymentCreated?.(created.id);
    bus.phase('init', 'done', `Deployment ${created.id} created (${created.totalChunks} chunks of ${formatBytes(created.chunkSize)})`);

    // 3. Upload and finalize.
    await uploadAndFinalize({ client, bus, deploymentId, file, bytes, chunkSize: created.chunkSize, totalChunks: created.totalChunks, signal });

    // 4. Apply.
    const { job, final } = await runJob({ client, bus, jobId: deploymentId, phase: 'apply', scope, signal });
    if (final.status !== 'completed') {
      const stale = (final.errorCode ?? job.errorCode) === DELTA_STALE_ERROR && (final.untouched ?? job.untouched);
      if (changedOnly && built && built.reused.files > 0 && stale) {
        bus.log('info', `Server: ${final.error ?? job.error ?? 'a reused file changed on the live site'}`, 'apply');
        return { kind: 'stale' };
      }
      throw jobFailure(final, job, 'DEPLOY_FAILED');
    }
    warnings.push(...(job.warnings ?? []));
    bus.phase('done', 'done', `Published to ${job.targetUrl ?? status.siteUrl}`);
    return {
      kind: 'done',
      result: {
        deploymentId,
        job,
        status: 'completed',
        sourceUrl: manifest.sourceUrl,
        targetUrl: job.targetUrl ?? status.siteUrl,
        package: { file: options.keepPackage || !built ? file : undefined, sha256, bytes },
        ...(built ? { liveTree: mergeLiveTree(options.liveTree, built.tree, scope) } : {}),
        reused: built ? built.reused : { files: 0, bytes: 0 },
        warnings,
        durationMs: Date.now() - started,
      },
    };
  } catch (error) {
    const wrapped = toShipcoveError(error, 'DEPLOY_FAILED');
    if (deploymentId && wrapped.code === 'CANCELLED') {
      await cancelQuietly(client, deploymentId, bus);
    }
    bus.error(wrapped.code, wrapped.message, wrapped.retryable);
    throw withDeploymentId(wrapped, deploymentId);
  } finally {
    if (built && !options.keepPackage) await built.cleanup().catch(() => undefined);
  }
}

/** Uploads every chunk, finalizes, and re-sends any chunks the server says are missing. */
async function uploadAndFinalize(args: {
  client: ShipcoveClient;
  bus: EventBus;
  deploymentId: string;
  file: string;
  bytes: number;
  chunkSize: number;
  totalChunks: number;
  only?: number[];
  signal: AbortSignal | undefined;
}): Promise<void> {
  const { client, bus, deploymentId, signal } = args;
  if (args.totalChunks !== expectedChunks(args.bytes, args.chunkSize)) {
    throw new ShipcoveError('PROTOCOL_MISMATCH', 'The server and the app disagree on the number of chunks.');
  }
  bus.phase('upload', 'start', `Uploading ${formatBytes(args.bytes)}`);
  let only = args.only;
  for (let round = 0; ; round += 1) {
    await uploadChunks({
      client,
      deploymentId,
      file: args.file,
      totalSize: args.bytes,
      chunkSize: args.chunkSize,
      totalChunks: args.totalChunks,
      ...(only ? { only } : {}),
      ...(signal ? { signal } : {}),
      onProgress: (sent, total) => bus.progress('upload', sent, total, 'bytes'),
    });
    if (round === 0) bus.phase('upload', 'done', 'Upload complete');
    bus.phase('finalize', 'start', 'Server is checking the uploaded package');
    try {
      const result = await client.finalize(deploymentId, signal);
      for (const warning of result.warnings ?? []) bus.log('warn', `Server: ${warning}`, 'finalize');
      bus.phase('finalize', 'done', 'The server accepted the package');
      return;
    } catch (error) {
      const missing = isShipcoveError(error) && error.details?.apiCode === 'shipcove_missing_chunks' ? error.details.missing : undefined;
      if (Array.isArray(missing) && missing.length > 0 && round < 2) {
        bus.log('warn', `The server is missing ${missing.length} chunk(s); sending them again.`, 'finalize');
        only = missing.map(Number);
        continue;
      }
      throw error;
    }
  }
}

/**
 * Drives a deploy or rollback job with POST /apply until the server says it is
 * done, mirroring the server's progress and log lines into events.
 *
 * A cancel request stops the loop only before the `swap` step; after that the
 * live site is being changed and stopping half-way would leave it in
 * maintenance mode, so the loop finishes the job first.
 */
export async function runJob(args: {
  client: ShipcoveClient;
  bus: EventBus;
  jobId: string;
  phase: Extract<Phase, 'apply' | 'rollback'>;
  /** What the job replaces; a files-only job skips the database steps. Default full. */
  scope?: PublishScope | undefined;
  signal?: AbortSignal | undefined;
  /** How long to keep retrying after the server stops answering. Default 15 minutes. */
  unreachableLimitMs?: number;
}): Promise<RunJobResult> {
  const { client, bus, jobId, phase, signal } = args;
  const unreachableLimit = args.unreachableLimitMs ?? 15 * 60_000;
  let lastLogId = 0;
  let lastStep: string | null = null;
  let failingSince: number | undefined;
  let final: ApplyResponse | undefined;
  const order = stepsFor(phase === 'apply' ? 'deploy' : 'rollback', args.scope ?? 'full');
  const startStep = (step: string) => {
    if (step === 'backup_db') bus.phase('backup', 'start', STEP_LABELS.backup_db as string);
    bus.step(phase, step, 'running', STEP_LABELS[step] ?? step);
  };
  bus.phase(phase, 'start', phase === 'apply' ? 'Applying the deployment on the server' : 'Rolling back on the server');

  while (!final) {
    const pastNoReturn = lastStep !== null && POINT_OF_NO_RETURN.has(lastStep);
    if (!pastNoReturn) throwIfAborted(signal);
    let answer: ApplyResponse;
    try {
      // Past the point of no return a cancel must not abort the request in flight.
      answer = await client.apply(jobId, pastNoReturn ? undefined : signal);
      failingSince = undefined;
    } catch (error) {
      const wrapped = toShipcoveError(error, 'SERVER_ERROR');
      if (wrapped.code === 'CANCELLED' && !pastNoReturn) throw wrapped;
      if (!wrapped.retryable && wrapped.code !== 'CANCELLED') throw wrapped;
      failingSince ??= Date.now();
      if (Date.now() - failingSince > unreachableLimit) {
        throw new ShipcoveError(
          phase === 'apply' ? 'DEPLOY_FAILED' : 'ROLLBACK_FAILED',
          `Lost contact with the server while the job was running (${wrapped.message}). The job is paused on the server; resume it to finish.`,
          { cause: error, retryable: true, details: { paused: true, step: lastStep } },
        );
      }
      bus.log('warn', `${wrapped.message} Still trying.`, phase);
      await sleep(5000);
      continue;
    }

    if (answer.step && answer.step !== lastStep) {
      // One apply call can run several steps; report each step passed, in order.
      for (const passed of stepsBetween(order, lastStep, answer.step)) {
        if (passed !== lastStep) startStep(passed);
        bus.step(phase, passed, 'done', STEP_LABELS[passed] ?? passed);
      }
      lastStep = answer.step;
      startStep(answer.step);
    }
    const percent = Math.max(0, Math.min(100, Math.round((answer.progress ?? 0) * 100)));
    bus.progress(phase, percent, 100, 'percent', answer.message ?? (answer.step ? STEP_LABELS[answer.step] : undefined));

    if (typeof answer.lastLogId === 'number' && answer.lastLogId > lastLogId) {
      lastLogId = await pullLogs(client, bus, jobId, lastLogId, phase);
    }
    if (answer.done) {
      final = answer;
      break;
    }
    if (answer.busy) await sleep(2000);
  }

  const job = await client.getDeployment(jobId, lastLogId, 1000).catch(() => undefined);
  if (job?.logs?.length) emitLogs(bus, job.logs, phase);
  const summary: Job = job ?? {
    id: final.id,
    kind: final.kind,
    status: final.status,
    step: final.step,
    progress: final.progress,
    error: final.error ?? null,
  };
  if (final.status === 'completed') {
    // Steps the last call finished without the client seeing them start.
    const finalStep = final.step && order.includes(final.step) ? final.step : order[order.length - 1]!;
    for (const passed of stepsBetween(order, lastStep, finalStep)) {
      if (passed !== lastStep) startStep(passed);
      bus.step(phase, passed, 'done', STEP_LABELS[passed] ?? passed);
    }
    if (finalStep !== lastStep) startStep(finalStep);
    bus.step(phase, finalStep, 'done', final.message ?? STEP_LABELS[finalStep] ?? finalStep);
  } else if (lastStep) {
    bus.step(phase, lastStep, 'failed', final.message ?? STEP_LABELS[lastStep] ?? lastStep);
  }
  if (summary.backup?.available) bus.phase('backup', 'done', 'Backup of the live site saved on the server');
  bus.phase(phase, 'done', final.status === 'completed' ? 'Job completed' : `Job ${final.status}`);
  return { job: summary, final };
}

/** The steps of each job kind, in order (PROTOCOL.md §3.5). */
export const DEPLOY_STEPS: readonly string[] = ['preflight', 'extract', 'db_import', 'db_prepare', 'db_replace', 'backup_db', 'swap', 'cleanup'];
export const ROLLBACK_STEPS: readonly string[] = ['preflight', 'db_import', 'db_prepare', 'backup_db', 'swap', 'cleanup'];
/** A files-only job never touches the database (plugin 1.3.0). */
export const DEPLOY_STEPS_FILES: readonly string[] = ['preflight', 'extract', 'swap', 'cleanup'];
export const ROLLBACK_STEPS_FILES: readonly string[] = ['preflight', 'swap', 'cleanup'];

/** The server's steps for a job of this kind and scope, in order. */
export function stepsFor(kind: 'deploy' | 'rollback', scope: PublishScope): readonly string[] {
  if (scope === 'files') return kind === 'deploy' ? DEPLOY_STEPS_FILES : ROLLBACK_STEPS_FILES;
  return kind === 'deploy' ? DEPLOY_STEPS : ROLLBACK_STEPS;
}

/**
 * Steps finished when the job moves from `from` to `to`: `from` itself and
 * everything between them. Unknown step names fall back to just `from`.
 */
export function stepsBetween(order: readonly string[], from: string | null, to: string): string[] {
  const end = order.indexOf(to);
  if (end < 0) return from ? [from] : [];
  const start = from === null ? 0 : order.indexOf(from);
  if (start < 0) return from ? [from] : [];
  return order.slice(start, Math.max(start, end));
}

async function pullLogs(client: ShipcoveClient, bus: EventBus, jobId: string, after: number, phase: Phase): Promise<number> {
  try {
    const job = await client.getDeployment(jobId, after, 1000);
    const logs = job.logs ?? [];
    emitLogs(bus, logs, phase);
    return logs.reduce((max, line) => Math.max(max, line.id), after);
  } catch (error) {
    bus.log('debug', `Could not fetch server log lines: ${toShipcoveError(error, 'SERVER_ERROR').message}`, phase);
    return after;
  }
}

function emitLogs(bus: EventBus, logs: NonNullable<Job['logs']>, phase: Phase): void {
  for (const line of logs) {
    const level: LogLevel = line.level === 'warning' ? 'warn' : line.level;
    bus.log(level, `Server: ${line.message}`, phase);
  }
}

function jobFailure(final: ApplyResponse, job: Job, code: 'DEPLOY_FAILED' | 'ROLLBACK_FAILED'): ShipcoveError {
  const reason = final.error ?? job.error ?? `the job ended as ${final.status}`;
  const effect = final.untouched || job.untouched
    ? 'The live site was not changed.'
    : final.reverted || job.reverted
      ? 'The live site was restored to how it was before.'
      : 'Check the live site: the server did not confirm that it was restored.';
  return new ShipcoveError(code, `The server could not finish: ${reason} ${effect}`, {
    details: {
      status: final.status,
      step: final.step,
      reverted: Boolean(final.reverted ?? job.reverted),
      untouched: Boolean(final.untouched ?? job.untouched),
    },
  });
}

function withDeploymentId(error: ShipcoveError, deploymentId: string | undefined): ShipcoveError {
  if (!deploymentId) return error;
  return new ShipcoveError(error.code, error.message, {
    cause: error.cause ?? error,
    retryable: error.retryable,
    ...(error.status !== undefined ? { status: error.status } : {}),
    details: { ...error.details, deploymentId },
  });
}

async function cancelQuietly(client: ShipcoveClient, id: string, bus: EventBus): Promise<void> {
  try {
    await client.cancel(id);
    bus.log('info', `Cancelled deployment ${id} on the server.`);
  } catch (error) {
    bus.log('warn', `Could not cancel deployment ${id} on the server: ${toShipcoveError(error, 'SERVER_ERROR').message}`);
  }
}

/** Rolls the site back to how it was just before `deploymentId` (PROTOCOL.md §3.8). */
export async function rollback(options: ConnectOptions & { deploymentId: string }): Promise<RunJobResult & { rollbackId: string }> {
  return withEvents(options, (bus) => rollbackWith(options, bus));
}

async function rollbackWith(options: ConnectOptions & { deploymentId: string }, bus: EventBus): Promise<RunJobResult & { rollbackId: string }> {
  const { client, status } = await connect({ ...options, bus });
  if (status.activeJob) {
    throw new ShipcoveError('BUSY', `Another ${status.activeJob.kind} (${status.activeJob.id}) is ${status.activeJob.status} on this site.`, {
      details: { activeJob: status.activeJob },
    });
  }
  if (!status.capabilities.includes('rollback')) {
    throw new ShipcoveError('PROTOCOL_MISMATCH', 'This version of the plugin does not support rollback.');
  }
  throwIfAborted(options.signal);
  const job = await client.createRollback(options.deploymentId, options.signal);
  bus.log('info', `Rollback job ${job.id} created for deployment ${options.deploymentId}.`, 'rollback');
  try {
    const result = await runJob({ client, bus, jobId: job.id, phase: 'rollback', scope: job.scope, signal: options.signal });
    if (result.final.status !== 'completed') throw jobFailure(result.final, result.job, 'ROLLBACK_FAILED');
    bus.phase('done', 'done', 'Rollback completed');
    return { ...result, rollbackId: job.id };
  } catch (error) {
    const wrapped = toShipcoveError(error, 'ROLLBACK_FAILED');
    if (wrapped.code === 'CANCELLED') await cancelQuietly(client, job.id, bus);
    bus.error(wrapped.code, wrapped.message, wrapped.retryable, 'rollback');
    throw withDeploymentId(wrapped, job.id);
  }
}

/**
 * Continues a job that was interrupted: re-sends missing chunks and finalizes
 * an upload, or keeps calling apply for a job that was already applying.
 * Needs the original package file only when chunks are missing.
 */
export async function resume(
  options: ConnectOptions & { deploymentId: string; packageFile?: string },
): Promise<RunJobResult> {
  return withEvents(options, (bus) => resumeWith(options, bus));
}

async function resumeWith(
  options: ConnectOptions & { deploymentId: string; packageFile?: string },
  bus: EventBus,
): Promise<RunJobResult> {
  const { client } = await connect({ ...options, bus });
  const job = await client.getDeployment(options.deploymentId, 0, 1, options.signal);
  const phase = job.kind === 'rollback' ? 'rollback' : 'apply';
  if (job.status === 'uploading') {
    if (!options.packageFile) {
      throw new ShipcoveError('CONFIG_INVALID', 'This deployment was still uploading; give the same package file to finish the upload.');
    }
    const bytes = (await stat(options.packageFile)).size;
    if (job.totalSize !== undefined && bytes !== job.totalSize) {
      throw new ShipcoveError('PACKAGE_INVALID', 'This is not the package that was being uploaded (the size differs).');
    }
    const totalChunks = job.totalChunks ?? 0;
    // The job does not repeat its chunk size; it is the server's chunkSize from GET /status.
    const status = await client.status(options.signal);
    const size = status.limits.chunkSize;
    if (expectedChunks(bytes, size) !== totalChunks) {
      throw new ShipcoveError('PROTOCOL_MISMATCH', 'The server changed its chunk size since the upload started; start a new deployment.');
    }
    await uploadAndFinalize({
      client,
      bus,
      deploymentId: job.id,
      file: options.packageFile,
      bytes,
      chunkSize: size,
      totalChunks,
      only: job.missingChunks ?? [],
      signal: options.signal,
    });
  } else if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
    throw new ShipcoveError('CONFIG_INVALID', `Deployment ${job.id} has already ended (${job.status}).`);
  }
  const result = await runJob({ client, bus, jobId: job.id, phase, scope: job.scope, signal: options.signal });
  if (result.final.status !== 'completed') {
    throw withDeploymentId(jobFailure(result.final, result.job, phase === 'apply' ? 'DEPLOY_FAILED' : 'ROLLBACK_FAILED'), job.id);
  }
  return result;
}

/** The server's deployment history, newest first. */
export async function history(options: ConnectOptions & { page?: number; perPage?: number }) {
  const client = plainClient(options);
  return client.listDeployments(options.page ?? 1, options.perPage ?? 20, options.signal);
}

/** Cancels a job that has not started applying. */
export async function cancelDeployment(options: ConnectOptions & { deploymentId: string }): Promise<Job> {
  const client = plainClient(options);
  return client.cancel(options.deploymentId, options.signal);
}

/** A client for one-off requests that need no job state. */
function plainClient(options: ConnectOptions): ShipcoveClient {
  return new ShipcoveClient(options.connection, { ...options.client, ...(options.bus ? { redactor: options.bus.redactor } : {}) });
}
