/**
 * Integration tests against real software. Nothing here is simulated:
 *
 * - SHIPCOVE_TEST_STUDIO_SITE      a WordPress Studio site (id, name or folder)
 *   SHIPCOVE_TEST_STUDIO_CONFIG    optional: Studio's config.json
 *   SHIPCOVE_TEST_STUDIO_CLI       optional: the Studio CLI (studio.bat or main.mjs)
 * - SHIPCOVE_TEST_MYSQL            optional: "host:port:user:password" of a MySQL/MariaDB
 *                                server where scratch databases may be created
 * - SHIPCOVE_TEST_CONNECTION       optional: connection string of a real WordPress site
 *                                running the Shipcove receiver plugin. THE TEST DEPLOYS
 *                                TO IT AND ROLLS BACK: use a throwaway site only.
 *
 * For a self-signed HTTPS test server, start Node with NODE_EXTRA_CA_CERTS set.
 * Each block skips itself, with the reason, when its variables are missing.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildPackage, type BuiltPackage } from '../src/package/builder';
import { findSite } from '../src/studio/detect';
import { parseConnectionString } from '../src/http/connection';
import { deploy, history, rollback } from '../src/deploy/orchestrator';
import type { EngineEvent } from '../src/events';
import { readAll } from './helpers/site';

const env = process.env;
const siteRef = env.SHIPCOVE_TEST_STUDIO_SITE;
const detect = env.SHIPCOVE_TEST_STUDIO_CONFIG ? { configFile: env.SHIPCOVE_TEST_STUDIO_CONFIG } : {};
const cli = env.SHIPCOVE_TEST_STUDIO_CLI ? { override: env.SHIPCOVE_TEST_STUDIO_CLI } : undefined;

const noSite = !siteRef && 'set SHIPCOVE_TEST_STUDIO_SITE to a WordPress Studio site';

async function build(dbStrategy: 'studio-cli' | 'converter'): Promise<BuiltPackage> {
  const site = await findSite(siteRef!, detect);
  return buildPackage({ site, dbStrategy, ...(cli ? { cli } : {}) });
}

describe.skipIf(!!noSite)(`building from a real Studio site${noSite ? ` (skipped: ${noSite})` : ''}`, () => {
  it('builds with the official Studio CLI export and with the fallback converter', async () => {
    const viaCli = await build('studio-cli');
    const viaConverter = await build('converter');
    try {
      expect(viaCli.dbExport!.method).toBe('studio-cli');
      expect(viaConverter.dbExport!.method).toBe('converter');
      expect(viaCli.manifest.db!.format).toBe('mysql-sql');
      expect(viaCli.dbExport!.tables.sort()).toEqual(viaConverter.dbExport!.tables.sort());
    } finally {
      await viaCli.cleanup();
      await viaConverter.cleanup();
    }
  });

  const mysql = env.SHIPCOVE_TEST_MYSQL;
  it.skipIf(!mysql)(`both database exports import into MySQL with identical contents${mysql ? '' : ' (skipped: set SHIPCOVE_TEST_MYSQL)'}`, async () => {
    const [host, port, user, password] = mysql!.split(':');
    const run = (args: string[], input?: Buffer) =>
      execFileSync('mysql', [`-h${host}`, `-P${port}`, `-u${user}`, '--default-character-set=utf8mb4', '-N', ...args], {
        input,
        env: { ...process.env, MYSQL_PWD: password },
        maxBuffer: 256 * 1024 * 1024,
      }).toString('utf8');
    const suffix = randomBytes(4).toString('hex');
    const dbs = [`shipcove_it_cli_${suffix}`, `shipcove_it_conv_${suffix}`];
    const packages = [await build('studio-cli'), await build('converter')];
    try {
      const sums: string[] = [];
      for (const [i, pkg] of packages.entries()) {
        run(['-e', `CREATE DATABASE \`${dbs[i]}\` CHARACTER SET utf8mb4`]);
        const sql = (await readAll(pkg.file, ['database.sql'])).get('database.sql')!;
        run([dbs[i]!], sql);
        const tables = pkg.dbExport!.tables.slice().sort();
        sums.push(run([dbs[i]!, '-e', `CHECKSUM TABLE ${tables.map((t) => `\`${t}\``).join(', ')}`]).replace(/^[^.]+\./gm, ''));
      }
      expect(sums[0]).toBe(sums[1]);
    } finally {
      for (const db of dbs) run(['-e', `DROP DATABASE IF EXISTS \`${db}\``]);
      for (const pkg of packages) await pkg.cleanup();
    }
  });
});

const conn = env.SHIPCOVE_TEST_CONNECTION;
const noDeploy = noSite || (!conn && 'set SHIPCOVE_TEST_CONNECTION to a throwaway site with the plugin');

describe.skipIf(!!noDeploy)(`deploying to a real WordPress with the plugin${noDeploy ? ` (skipped: ${noDeploy})` : ''}`, () => {
  const titleOf = async (url: string) => {
    const html = await (await fetch(url, { redirect: 'follow' })).text();
    return /<title>([^<]*)/i.exec(html)?.[1]?.trim();
  };

  it('publishes the Studio site, then rolls the live site back exactly', async () => {
    const connection = parseConnectionString(conn!);
    const before = await titleOf(connection.url + '/');
    const events: EngineEvent[] = [];
    const site = await findSite(siteRef!, detect);

    const result = await deploy({ connection, site, ...(cli ? { build: { cli } } : {}), onEvent: (e) => events.push(e) });
    expect(result.status).toBe('completed');
    expect(result.targetUrl).toBe(connection.url);
    const done = events.filter((e) => e.type === 'step' && e.status === 'done').map((e) => (e as { step: string }).step);
    expect(done).toEqual(expect.arrayContaining(['extract', 'db_import', 'db_replace', 'backup_db', 'swap']));
    const after = await titleOf(connection.url + '/');
    expect(after).toBeTruthy();

    const listed = await history({ connection });
    expect(listed.items.some((j) => j.id === result.deploymentId && j.status === 'completed')).toBe(true);

    const back = await rollback({ connection, deploymentId: result.deploymentId });
    expect(back.job.status).toBe('completed');
    expect(await titleOf(connection.url + '/')).toBe(before);
  });
});
