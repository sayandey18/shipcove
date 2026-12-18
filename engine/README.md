# @shipcove/engine

The deployment engine of Shipcove. It finds WordPress Studio sites on the
computer, turns one into a deployment package, uploads it to a WordPress site
running the **Shipcove Receiver** plugin over signed HTTPS, and drives the
deployment, rollback and history on that server.

It is a Node.js library (the Electron app in `/app` imports it) with a small
command-line tool for testing and scripting. It speaks the wire protocol in
`docs/PROTOCOL.md` (v1).

Requires Node.js 22.5 or newer (it uses the built-in `node:sqlite`). Electron
36+ ships a new enough Node.

## Using it from code

```ts
import { detectStudioSites, parseConnectionString, deploy, rollback, history } from '@shipcove/engine';

const { sites } = await detectStudioSites();            // ~/.studio/config.json
const connection = parseConnectionString(pasted);       // "shipcove1.…" from the plugin's settings page

const result = await deploy({
  connection,
  site: sites[0],
  preserveUsers: false,
  onEvent: (event) => console.log(event),               // phase, step, progress, log, error
});

await rollback({ connection, deploymentId: result.deploymentId });
const jobs = await history({ connection });
```

Main exports:

| Area | Functions |
|---|---|
| Studio | `detectStudioSites`, `findSite`, `inspectSite`, `locateStudioCli`, `exportDatabase` |
| Package | `buildPackage`, `verifyPackage`, `convertSqliteToMysql` |
| Server | `connect`, `deploy`, `rollback`, `resume`, `history`, `cancelDeployment`, `ShipcoveClient` |
| Settings | `ProfileStore` (saved sites, secret encrypted by a `SecretCipher`), `HistoryStore` |
| Connection | `parseConnectionString`, `formatConnectionString`, `checkConnection` |

Every error is a `ShipcoveError` with a stable `code` (for example
`AUTH_FAILED`, `PLUGIN_NOT_FOUND`, `BUSY`, `PACKAGE_INVALID`, `DEPLOY_FAILED`)
and a message written for the person using the app. Errors from a deployment
carry `details.deploymentId`, and `DEPLOY_FAILED` says whether the live site
was restored (`reverted`) or never touched (`untouched`).

Events (`onEvent`):

- `phase`: start/done of detect, export-db, build-package, verify-package,
  upload, apply, backup, rollback.
- `step`: each server step (`preflight`, `extract`, `db_import`, `db_prepare`,
  `db_replace`, `backup_db`, `swap`, `cleanup`) as running, done or failed, in
  order, even when the server runs several in one call.
- `progress`: bytes or percent.
- `log`: engine lines and the server's own job log.

Secrets never appear in events or logs: the access-key secret is registered
with a redactor before the first request.

### Saving sites (Electron)

`ProfileStore` never writes a secret in plain text. Give it a `SecretCipher`;
in Electron, wrap `safeStorage` (Windows DPAPI):

```ts
const cipher = {
  name: 'safeStorage',
  encrypt: (s: string) => safeStorage.encryptString(s).toString('base64'),
  decrypt: (d: string) => safeStorage.decryptString(Buffer.from(d, 'base64')),
};
const store = new ProfileStore(path.join(app.getPath('userData'), 'sites.json'), cipher);
```

## Command line

```
node dist/cli.js sites
node dist/cli.js build "My Site" --out my-site.zip
SHIPCOVE_CONNECTION=shipcove1.… node dist/cli.js deploy "My Site"
SHIPCOVE_CONNECTION=shipcove1.… node dist/cli.js rollback <deployment-id>
```

Run `node dist/cli.js --help` for every command. The connection string is
only read from `SHIPCOVE_CONNECTION` or standard input (`--connection-stdin`),
never from a command-line argument, so it does not end up in shell history.
Ctrl+C cancels safely: before the live site is switched the job is cancelled
on the server; once switching has started the engine lets it finish.

## How a deployment works

1. **Find the site.** Studio keeps its sites in `~/.studio/config.json`
   (`%USERPROFILE%\.studio\config.json` on Windows). The engine reads it, or
   takes a plain folder.
2. **Export the database.** WordPress Studio sites run on **SQLite**, through
   the SQLite Database Integration plugin. The engine never assumes MySQL: a
   site without the SQLite drop-in is refused.
   - First choice is Studio's own CLI: `studio export <file> --mode db --path <site>`,
     which runs `wp sqlite export` and writes a MySQL-compatible dump.
   - If the Studio CLI cannot be found, a built-in converter reads the SQLite
     file directly and writes the same MySQL SQL, using the MySQL column
     definitions the SQLite integration keeps: the information-schema tables
     of the newer driver (`_wp_sqlite_mysql_information_schema_*`), or, for
     sites made by the older driver (SQLite integration 2.x),
     `_mysql_data_types_cache`, rebuilt the way the integration's own
     reconstructor does. Choose with `dbStrategy` / `--db` (`auto`,
     `studio-cli`, `converter`).
3. **Check the SQL.** The dump is split and checked against the subset the
   receiver accepts (only `DROP/CREATE TABLE` and `INSERT` on the site's own
   tables; nothing that changes server settings, other databases, files or
   users).
4. **Build the package.** `manifest.json`, `database.sql`, `checksums.sha256`
   and `wp-content/` (themes, plugins, uploads, mu-plugins, languages), with a
   SHA-256 for every file. Studio internals, caches, backups, `.git`,
   `node_modules`, `.env` and similar files are left out; a `.deployignore`
   in the site adds patterns. Links inside `wp-content` are followed only
   when they point inside the site folder; a link to anything outside it is
   left out with a warning, so unrelated files on the computer are never
   uploaded. The PHP version comes from Studio's site list and is left out
   of the manifest when unknown. The finished zip is re-read and checked the
   way the server will check it.
5. **Upload.** In chunks of the size the server asks for (8 MB by default),
   up to 3 at a time, every request signed with HMAC-SHA256. Interrupted
   uploads resume with only the missing chunks.
6. **Apply.** The engine calls `apply` until the server reports done, shows
   each step and pulls the server's log. The server backs up the live
   database and files before switching, and rolls itself back if the switch
   fails.

### WordPress Studio findings

- Studio's database is SQLite: `wp-content/database/.ht.sqlite`. With the
  SQLite integration 3.x it can instead sit in a random hidden folder named by
  `wp-content/database/db-path.php` or `DB_PATH`. The engine follows the
  plugin's own order: `DB_PATH`, `FQDB`, `FQDBDIR`/`DB_DIR` + `DB_FILE`,
  `db-path.php`, then the older `.ht.sqlite` names.
- The official export (`studio export --mode db`, Studio CLI 2.6) writes a
  mysqldump-style file with one `INSERT` per row and no `SET NAMES`, so it
  must be imported as utf8mb4. The engine and the receiver both do.
- Studio's site list holds the site path, local URL and PHP version; the
  local URL in the database (`home`) is what gets replaced by the live URL.
- On Windows the CLI is found at `%LOCALAPPDATA%\studio\bin\studio.bat`, in
  `%LOCALAPPDATA%\studio\app-<version>\resources`, from the launcher path the
  Studio app records in `config.json`, or on `PATH`. The engine runs
  `node main.mjs` directly so nothing passes through `cmd.exe`.

## Tests

```
npm test                  # unit tests (no network)
npm run test:integration  # real software, see below
```

**Unit tests** (80): signing against vectors computed independently in
Python, connection strings, the HTTP client against a local server that
checks every signature itself (retries, timeouts, redirects, the
`?rest_route=` fallback, error mapping, chunked and resumed uploads), site
detection, package building and tamper detection on a real Studio database,
converting a real database made by the older SQLite driver (v2.2.23), the SQL
checks, the stores, and the job loop.

**Integration tests** run against real software and skip themselves, with the
reason, when not configured:

| Variable | What |
|---|---|
| `SHIPCOVE_TEST_STUDIO_SITE` | A Studio site (id, name or folder) |
| `SHIPCOVE_TEST_STUDIO_CONFIG`, `SHIPCOVE_TEST_STUDIO_CLI` | Optional paths to Studio's config.json and CLI |
| `SHIPCOVE_TEST_MYSQL` | `host:port:user:password` of a MySQL/MariaDB where `shipcove_it_*` databases may be created |
| `SHIPCOVE_TEST_CONNECTION` | Connection string of a **throwaway** WordPress site with the plugin. The test deploys to it and rolls back. |

For a test server with a self-signed certificate, run with
`NODE_EXTRA_CA_CERTS=<cert.pem>`.

### What was tested for real

On Linux, against a real WordPress Studio site (Studio CLI 2.6.0, SQLite
integration 3.2) and a real WordPress 7.2 + MariaDB 10.11 site behind HTTPS
with the receiver plugin:

- Studio's export and the built-in converter produce identical tables in
  MariaDB (`CHECKSUM TABLE` matches), including text with quotes,
  backslashes, NUL bytes, emoji and a 2.4 MB option.
- Deploy published the Studio site; URLs were replaced, including inside
  serialized PHP data, and the live site's access key was kept.
- Rollback of the newest deployment restored the previous one; rolling back
  the first restored the original live site exactly.
- A site made by the older SQLite driver (v2.2.23, a WordPress 7.2 site with
  a plugin-style table using FULLTEXT, UNIQUE and TEXT indexes and
  decimal/datetime defaults) converted, imported into MariaDB in strict mode
  with identical rows, deployed and rolled back.
- Keeping the live site's users, cancelling with Ctrl+C mid-upload (live site
  untouched), killing the process mid-upload and resuming, and a site where
  `/wp-json/` is blocked (the engine switched to `?rest_route=`) all worked.

## Limits

- **Windows was not run for real.** The Windows paths (Studio's CLI and
  config locations, `%LOCALAPPDATA%`) are covered by unit tests, but the
  engine has not run on a Windows machine. The combined end-to-end test and
  the Windows installer are built and checked on the release branch.
- **Older-driver sites without Studio's CLI.** The older SQLite driver never
  recorded index prefix lengths or table options. The converter uses the
  whole column where MySQL allows it and 191 characters otherwise (as
  WordPress core does), InnoDB and utf8mb4_unicode_520_ci. A recorded type is
  used only if it is a known MySQL type name with plain sizes (or quoted
  values for enum and set) and at most `unsigned` or `zerofill`. A column with
  no recorded type, or one outside that list, gets one from its SQLite type
  (text, int, double or blob), with a warning. Data is copied exactly either
  way.
- **Links outside the site folder** inside `wp-content` (for example a plugin
  folder linked from a development folder) are not deployed; copy the folder
  into the site to publish it.
- **Export while the site is busy.** The database is read while Studio may be
  running. Studio's export handles this; the converter reads a consistent
  snapshot but cannot see writes that land during the export.
- **Very repetitive large files** (over 1 MB that compress more than 200:1,
  which the server refuses as a possible zip bomb) are put in the package
  uncompressed, so the package is bigger.
- **Server limits apply.** The package size, file count and single SQL
  statement size (16 MB by default) come from the server; a site over them is
  refused before upload with a message saying which limit.
- **Self-signed certificates** must be trusted by the system, or passed with
  `NODE_EXTRA_CA_CERTS` when Node starts; the engine never turns off
  certificate checks. Plain `http://` is only allowed for `localhost` test
  servers.
- **Proxies.** Node's `fetch` uses a proxy only with `NODE_USE_ENV_PROXY=1`.
  In Electron, pass `client: { fetch: net.fetch }` to use the system's proxy
  settings.
- Requires receiver plugin protocol v1 with commit `4f844c1` or later of the
  plugin; earlier builds counted every request as a failed sign-in and locked
  the engine out after about 30 requests.
