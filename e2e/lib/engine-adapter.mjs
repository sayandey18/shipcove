// Connects the e2e suite to the real WPShip engine (engine/).
//
// The suite needs four things from the engine: build a package from a Studio
// site folder, deploy it to a target, roll a deployment back, and describe
// itself. This file maps those onto the engine's public API. It contains no
// deployment logic of its own: if the engine is missing or its API changes,
// the suite fails instead of pretending.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseConnectionString } from './client.mjs';

export async function createEngineAdapter({ root, work, caFile, execIn }) {
  const pkgJson = path.join(root, 'engine', 'package.json');
  if (!fs.existsSync(pkgJson)) {
    throw new Error('engine/package.json not found: the engine has not landed on this branch yet');
  }
  const meta = JSON.parse(fs.readFileSync(pkgJson, 'utf8'));
  const entry = path.join(root, 'engine', meta.main || 'dist/index.js');
  if (!fs.existsSync(entry)) {
    throw new Error(`engine entry ${entry} not found; run "npm run build" in engine/ first`);
  }
  // Trust the e2e CA for any HTTPS the engine does, with verification left on.
  process.env.NODE_EXTRA_CA_CERTS = caFile;
  const engine = await import(pathToFileURL(entry).href);

  return {
    describe: () => ({ name: meta.name, version: meta.version, entry: path.relative(root, entry), exports: Object.keys(engine).sort() }),

    // Creates an access key on the target the way an administrator would, by
    // calling the plugin's own key-creation code inside the container.
    pairTarget({ targetUrl, plugin }) {
      const res = execIn('target', ['php', '/e2e/php/create-key.php', 'e2e'], { quiet: true, host: 'localhost:8443' });
      const conn = res.stdout.trim().split('\n').pop();
      const creds = parseConnectionString(conn);
      if (creds.url.replace(/\/$/, '') !== targetUrl) throw new Error(`key was issued for ${creds.url}, expected ${targetUrl}`);
      fs.writeFileSync(path.join(work, 'connection-string.txt'), conn + '\n', { mode: 0o600 });
      return { ...creds, connectionString: conn, pluginBasename: plugin.basename, pluginFolder: plugin.folder };
    },

    async deploy() {
      throw new Error('engine adapter: deploy is not mapped to the engine API yet');
    },
    async rollback() {
      throw new Error('engine adapter: rollback is not mapped to the engine API yet');
    },
    buildPackage: null,
  };
}
