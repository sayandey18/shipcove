# Shipcove wire protocol (v1)

This document is the contract between the Shipcove desktop engine (`/engine`, `/app`)
and the Shipcove Receiver WordPress plugin (`/plugin`). Anything not written here is
not part of the contract. Changes bump the version line at the end of this file.

- Protocol version: **1**
- REST namespace: **`shipcove/v1`**
- Package schema version: **1**

---

## 1. Connecting to a site

The plugin adds **Settings → Shipcove** to wp-admin. An administrator creates an
access key there. The key is shown **once** as three values and as one
connection string:

| Field | Example | Notes |
|---|---|---|
| Site URL | `https://example.com` | The site's `home` URL. |
| Key ID | `wpk_3f9a1c2b7d4e5f60` | Public identifier, `wpk_` + 16 lowercase hex. |
| Secret | `Zt0…` | 43 chars, base64url (32 random bytes). Never sent over the wire. |
| Connection string | `shipcove1.eyJ1cmwiOi…` | `shipcove1.` + base64url(JSON `{"v":1,"url":…,"keyId":…,"secret":…}`), no padding. |

The app should accept either the connection string or the three fields, and must
store the secret encrypted (e.g. Windows DPAPI / Electron `safeStorage`).

On the server, the secret is stored encrypted with libsodium `secretbox`, keyed
from the site's `AUTH_KEY`/`SECURE_AUTH_KEY` salts. If those salts change, existing
keys stop working and must be re-created. Keys can be revoked in wp-admin.

### Locating the API

Base URL: `{siteUrl}/wp-json/shipcove/v1`.
If the site has plain permalinks, `/wp-json/` returns 404; the client then uses
`{siteUrl}/?rest_route=/shipcove/v1/...`. The signed PATH (below) is identical in
both cases.

### HTTPS

The plugin refuses every API call that does not arrive over HTTPS
(`403 shipcove_https_required`), unless the site defines
`define('SHIPCOVE_ALLOW_INSECURE', true);` in `wp-config.php` (local testing only).
Behind a TLS-terminating proxy that hides HTTPS from PHP, define
`SHIPCOVE_TRUST_FORWARDED_PROTO` to trust `X-Forwarded-Proto: https`.

---

## 2. Authentication (HMAC-SHA256)

Every request (including `GET /status`) carries four headers:

| Header | Value |
|---|---|
| `X-Shipcove-Key` | Key ID |
| `X-Shipcove-Timestamp` | Unix time in seconds (integer, UTC) |
| `X-Shipcove-Nonce` | 16–64 chars of `[A-Za-z0-9_-]`, unique per request (use 24+ random bytes, base64url) |
| `X-Shipcove-Signature` | lowercase hex `HMAC-SHA256(secret, stringToSign)` |

The HMAC key is the **secret string exactly as displayed** (its ASCII bytes; do
not base64-decode it).

```
stringToSign = METHOD + "\n" + PATH + "\n" + TIMESTAMP + "\n" + NONCE + "\n" + hex(sha256(body))
```

- `METHOD`: upper-case HTTP method as the server routes it (`GET`, `POST`, `PUT`, `DELETE`).
  Do not use `X-HTTP-Method-Override`; if you do, sign the overridden method.
- `PATH`: the REST route, starting with `/shipcove/v1`, **without** `/wp-json`, without
  query string, exactly as in the endpoint table, e.g. `/shipcove/v1/deployments/01j…/chunks/3`.
  No endpoint takes a security-relevant query parameter.
- `TIMESTAMP`, `NONCE`: the header values, verbatim.
- `body`: the exact raw bytes of the request body. Empty body → `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`.

Server rules:

- Timestamp must be within **±300 s** of server time, else `401 shipcove_clock_skew`
  (the error data includes `serverTime` so the client can report the skew).
- Each nonce is accepted once per key within the skew window, else `401 shipcove_replay`.
- Signatures are compared in constant time (`hash_equals`).
- Unknown/revoked key → `401 shipcove_bad_key`; wrong signature → `401 shipcove_bad_signature`.
- Rate limits: 30 failed authentications per IP per 5 minutes → `429 shipcove_rate_limited`
  for 15 minutes. 1200 authenticated requests per key per minute → `429`.
  `429` responses include a `Retry-After` header.

JSON request bodies are sent with `Content-Type: application/json` and are at most
2 MiB. All responses are JSON.

Test vector (use it to check a client implementation):

```
secret    cPTR-0rHUg1_yAjM2wEbbcjXWWIOJB2fXKTrTbKNBfg
method    POST
path      /shipcove/v1/deployments/01m9tehkp66bcrtjgb8hgwy9kc/chunks/0
timestamp 1797257733
nonce     abcdefghijklmnopqrstuvwx
body      hello            (5 bytes, no newline)
signature 1563e44f72e3b44b7dcd853cfdad77b8e881898045f25afc91ff8925cac2ee8e
```

The same request signed with the old path `/wpship/v1/deployments/01m9tehkp66bcrtjgb8hgwy9kc/chunks/0`
(see §8) gives `2433e65e342b31258aa6867293bd08e263beedb3723ed6f55c903526675abd6f`.

The server checks the signature once per HTTP request. (WordPress runs a
route's permission check again while it builds the `Allow` response header;
the plugin answers that repeat from the first result, so it never counts as a
replay or a failure.)

### Error format

Standard WordPress REST errors:

```json
{ "code": "shipcove_bad_signature", "message": "Human readable text.", "data": { "status": 401 } }
```

All plugin error codes start with `shipcove_`. A `401`/`403` whose code does **not**
start with `shipcove_` means something in front of the plugin (security plugin,
WAF, basic auth) rejected the call. A 404 with code `rest_no_route` means the
plugin is not installed or not active.

---

## 3. Endpoints

All paths below are relative to the namespace root `/shipcove/v1`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/status` | Server capabilities and limits |
| POST | `/deployments` | Create a deployment and start an upload |
| PUT or POST | `/deployments/{id}/chunks/{n}` | Upload chunk `n` (raw bytes) |
| POST | `/deployments/{id}/finalize` | Verify the uploaded package |
| POST | `/deployments/{id}/apply` | Run (or continue) the job; call repeatedly |
| GET | `/deployments/{id}` | Job status, progress, log lines |
| GET | `/deployments` | History |
| POST | `/deployments/{id}/rollback` | Create a rollback job for a completed deployment |
| DELETE | `/deployments/{id}` | Cancel a job that has not started applying |
| POST | `/exports` | Start exporting the live site for a Studio site (§9) |
| GET | `/exports/{id}` | Export status, progress, log lines (§9) |
| POST | `/exports/{id}/run` | Run (or continue) the export; call repeatedly (§9) |
| GET | `/exports/{id}/download` | Part of the finished export (§9) |
| DELETE | `/exports/{id}` | End an export and delete its file (§9) |

`{id}` is 26 chars of `[0-9a-z]`.

### 3.1 `GET /status`

```json
{
  "plugin": "shipcove-receiver", "pluginVersion": "1.0.0", "protocol": 1,
  "siteUrl": "https://example.com", "wpVersion": "6.7.1", "phpVersion": "8.2.12",
  "db": { "server": "MariaDB", "version": "10.11.6", "charset": "utf8mb4" },
  "https": true,
  "limits": {
    "chunkSize": 8388608, "maxPackageBytes": 2147483648,
    "maxUncompressedBytes": 8589934592, "maxEntries": 200000,
    "maxSqlStatementBytes": 16777216, "stepSeconds": 20,
    "php": { "upload_max_filesize": "64M", "post_max_size": "64M", "memory_limit": "256M", "max_execution_time": 30 }
  },
  "diskFreeBytes": 123456789,
  "activeJob": null,
  "maintenance": false,
  "capabilities": ["chunked-upload", "rollback", "preserve-users", "put-or-post-chunks", "keep-tables", "files-only", "delta-upload", "export"],
  "problems": []
}
```

`problems` lists setup issues that would stop a deployment (for example the
data directory is not writable, or the database user lacks a privilege), as
plain-language strings. Show them to the user before uploading; an empty list
means the site is ready.

`diskFreeBytes` is `null` if the host disables `disk_free_space`.
`activeJob` is `{ "id", "kind", "status" }` or `null`.

### 3.2 `POST /deployments` (init)

Request:

```json
{
  "manifest": { …contents of manifest.json… },
  "totalSize": 52428800,
  "sha256": "<hex sha256 of the whole package .zip>",
  "options": { "preserveUsers": false }
}
```

- `manifest` is used for early checks only (size, versions, prefix). The copy inside
  the package is authoritative and must be byte-for-byte equivalent JSON
  (compared after parsing). The server never trusts either without validation.
- `options.preserveUsers` (default `false`): keep the production `users` and
  `usermeta` tables instead of the package's. See §6.4.
- `options.keepTables` (default none; plugin 1.2.0, capability `keep-tables`):
  a list of table names **without** the prefix, like `["comments", "commentmeta"]`,
  whose production copy is kept instead of the package's. See §6.6. At most 64
  names of `[a-z0-9_]{1,56}`; the core content tables (`options`, `posts`,
  `postmeta`, `terms`, `termmeta`, `term_taxonomy`, `term_relationships`,
  `links`, `users`, `usermeta`) and the plugin's own tables are refused with
  `400 shipcove_bad_request`, and so are `wc_orders`, `wc_customer_lookup` or
  `woocommerce_payment_tokens` without `preserveUsers`. Keeping `wc_orders` when
  production's WooCommerce does not store orders only in its own tables answers
  `409 shipcove_keep_unsupported` with the reason. A client must check the
  capability first: an older plugin ignores the option.

Response `201`:

```json
{ "id": "01jf…", "status": "uploading", "chunkSize": 8388608, "totalChunks": 7,
  "expiresAt": "2026-12-15T10:00:00Z" }
```

Errors: `409 shipcove_busy` if another job is uploading/uploaded/applying (a job
with no activity for 60 minutes is cancelled automatically and does not count);
`413 shipcove_too_large`; `400 shipcove_bad_manifest`; `507 shipcove_disk_full`.

### 3.3 `PUT|POST /deployments/{id}/chunks/{n}`

- Body: raw bytes, `Content-Type: application/octet-stream`.
- `n` is 0-based. Every chunk is exactly `chunkSize` bytes except the last, which is
  `totalSize - chunkSize*(totalChunks-1)`. Wrong length → `400 shipcove_bad_chunk`.
- Chunks may be sent in any order and in parallel (max 3 in flight recommended).
  Re-sending a chunk overwrites it (idempotent).
- The signature already covers `sha256(body)`, so each chunk's integrity is verified.
- Some hosts block `PUT`; the same route accepts `POST`. Clients should try `PUT`
  and fall back to `POST` on `405`/`403` without a `shipcove_` code.

Response `200`: `{ "chunk": 3, "receivedChunks": 4, "totalChunks": 7 }`

### 3.4 `POST /deployments/{id}/finalize`

Body: `{}`. Checks that all chunks arrived, the size and SHA-256 match, and
validates the package structure (§5). Response `200`:

```json
{ "id": "…", "status": "uploaded", "warnings": ["Skipping wp-content/db.php (SQLite drop-in)"] }
```

Errors: `400 shipcove_missing_chunks` (data: `missing: [n…]`), `400 shipcove_checksum_mismatch`,
`422 shipcove_invalid_package` (data: `problems: [string…]`). A package that fails
validation moves the job to `failed`; start a new deployment.

### 3.5 `POST /deployments/{id}/apply`

Body: `{}`. Starts the job if it is `uploaded` (deploy) or `ready` (rollback),
then does as much work as fits in one time slice (`limits.stepSeconds`, about
20 s) and returns. **The client calls it again until `done` is true.** There is
no background processing that the client can rely on: if the client stops
calling, the job pauses (the site stays in maintenance mode only if the pause
happens inside the short swap window, and maintenance auto-expires after 30
minutes).

Response `200`:

```json
{ "id": "…", "kind": "deploy", "status": "applying", "step": "db_import",
  "progress": 0.42, "done": false, "message": "Importing database (1.2 MB of 3.0 MB)",
  "lastLogId": 57 }
```

`warnings` (array of strings) is included when the job has warnings; show them
to the user when the job ends.

When finished: `status` is `completed` or `failed`, `done` is `true`. On failure
`error` holds a message and `reverted` tells whether production was restored
(`true`) or never touched (`untouched: true`). `errorCode` (plugin 1.3.0) names
the reason when the client should act on it; the only one so far is
`shipcove_delta_stale` (§4.5). If another request is already
running a slice of the same job the server answers `202` with the same body
and `"busy": true`; wait 2 s and call again.

Steps of a deploy, in order (names are stable, use them for UI):

| Step | What happens | Production affected? |
|---|---|---|
| `preflight` | Re-hash the package, check disk space and DB privileges | No |
| `extract` | Extract `wp-content/` into a staging dir, verifying every SHA-256; then copy the files listed in `reuse.sha256` (§4.5) from the live site, verifying each one | No |
| `db_import` | Import `database.sql` into temporary tables (`wpt<6 chars>_` prefix) | No |
| `db_prepare` | Rename prefixed keys, carry over Shipcove settings, fix plugins list | No |
| `db_replace` | Serialization-safe search/replace source URL → production URL | No |
| `backup_db` | Dump the current production tables to a SQL file | No |
| `swap` | Maintenance on; move current dirs to the backup, move staged dirs in; atomic `RENAME TABLE` swap; maintenance off | **Yes**, a few seconds |
| `cleanup` | Drop the old tables (`wpo<6 chars>_`), delete staging files, clear rewrite rules, prune old backups | No |

A rollback job has the steps `preflight`, `db_import` (from the backup dump),
`db_prepare`, `backup_db`, `swap`, `cleanup`.

**Files only** (plugin 1.3.0, capability `files-only`). A package without a
database (§4.1) makes a job with `scope: "files"`, whose steps are only
`preflight`, `extract`, `swap`, `cleanup`: the live database is not imported,
not backed up and not switched, and nothing in it changes (the permalink flush
after the job still runs). Its backup holds only the folders it moved aside,
so `backup.database` is `false`, and rolling it back is a files-only rollback
with the steps `preflight`, `swap`, `cleanup`. `options.preserveUsers` means
nothing for such a job, and `options.keepTables` is refused with
`400 shipcove_bad_request`. A client must check the capability first: an older
plugin turns down a package without a database (`400 shipcove_bad_manifest`).

**Database only.** A package with `database.sql` and no `wp-content/` files
changes only the database (any plugin version: §4.3 leaves folders that are
not in the package as they are). Plugin 1.3.0 reports such a job with
`scope: "database"`.

If anything fails before `swap`, the temporary tables and staging files are
deleted and production is untouched. If `swap` fails part-way, every rename is
reversed in reverse order. Once `swap` has finished the new site is live: a
problem during `cleanup` no longer undoes the deployment. The job still ends
`completed`, and the problem is reported in `warnings` (for example leftover
`wpo…_` tables that can be dropped by hand). A job whose slice crashed (fatal error, timeout) is
resumed by the next `apply` call; a step that fails 3 times fails the job.

### 3.6 `GET /deployments/{id}`

Query (optional, not signed): `logsAfter` (log id, default 0), `logLimit` (default 200, max 1000).

```json
{
  "id": "…", "kind": "deploy", "scope": "full", "status": "applying", "step": "db_replace",
  "progress": 0.61, "message": "…", "createdAt": "…", "updatedAt": "…", "finishedAt": null,
  "totalSize": 52428800, "receivedChunks": 7, "totalChunks": 7, "missingChunks": [],
  "sourceUrl": "http://localhost:8881", "targetUrl": "https://example.com",
  "options": { "preserveUsers": false },
  "error": null, "errorCode": null, "reverted": false,
  "backup": { "available": true, "filesAvailable": true, "database": true, "dbBytes": 1234567, "dirs": ["plugins","themes","uploads"] },
  "rollbackOf": null, "rolledBackBy": null,
  "warnings": [],
  "logs": [ { "id": 56, "time": "2026-12-14T10:01:02Z", "level": "info", "message": "…" } ]
}
```

`level` is `debug`, `info`, `warning` or `error`.

`scope` (plugin 1.3.0) says what the job replaces: `full`, `files` (no
database step; the live database is left as it is) or `database` (no
`wp-content/` folder). A plugin older than 1.3.0 leaves it out; its jobs are
`full`. `backup.database` (plugin 1.3.0) is `false` when the backup holds no
database dump (a files-only job), and missing or `true` otherwise. A rollback
job's scope is what its source's backup holds: rolling back a files-only job
restores only the files.

### 3.7 `GET /deployments`

Query (optional): `page` (1-based), `perPage` (default 20, max 100).
Response: `{ "items": [ {…same summary fields as 3.6 without logs…} ], "total": 12, "page": 1, "perPage": 20 }`, newest first.

### 3.8 `POST /deployments/{id}/rollback`

Body: `{}`. Allowed for a `completed` job (deploy or rollback) whose backup is
still available. Creates a new job with `kind: "rollback"`, `status: "ready"`,
`rollbackOf: "{id}"`; returns it (`201`). Drive it with
`POST /deployments/{newId}/apply` exactly like a deploy.

Rolling back job X restores the site as it was **just before X**. This also
discards anything deployed after X. The rollback itself takes a fresh backup, so
it can be rolled back too. The file backup of X is moved back into place (not
copied), so after a rollback X's `backup.filesAvailable` becomes `false` and X
cannot be rolled back a second time (roll back the rollback instead).

A rollback restores the database exactly: production tables that were created
after the backup was taken (for example by the deployment being undone) are
removed, along with the restored tables being put back.

Errors: `409 shipcove_busy`, `410 shipcove_backup_gone`, `409 shipcove_bad_state`.

### 3.9 `DELETE /deployments/{id}`

Cancels a job in `uploading`, `uploaded` or `ready` and deletes its files.
Response: the job with `status: "cancelled"`.

Some servers refuse the `DELETE` method itself (Apache does on a site with
plain permalinks, where the `?rest_route=` request goes to the front page, and
some firewalls do too): they answer 405, 501, or a 403 without a `shipcove_`
code. The client then sends the same request as `POST` with the header
`X-HTTP-Method-Override: DELETE`. WordPress's REST server applies the override
before routing, so the plugin sees a `DELETE` and the signature is computed
over `DELETE` as usual.

### Job statuses

`uploading` → `uploaded` → `applying` → `completed` | `failed`;
rollback jobs start at `ready`. Any non-applying job can become `cancelled`.

---

## 4. Package format

One `.zip` file (deflate or store; ZIP64 allowed). `database.sql` is left out
of a files-only package (§4.1), and a database-only package has no
`wp-content/` files. Paths use `/`, UTF-8,
relative, no `.`/`..` segments, no leading `/`, no drive letters, no
backslashes, no duplicates, **no symlinks** (Unix mode `0120000` in external
attributes is rejected) and no special files.

```
manifest.json
checksums.sha256
database.sql
reuse.sha256                    (optional, §4.5)
wp-content/index.php            (optional)
wp-content/themes/…
wp-content/plugins/…
wp-content/mu-plugins/…         (optional)
wp-content/uploads/…            (optional)
wp-content/languages/…          (optional)
wp-content/fonts/…              (optional)
```

Directory entries (names ending in `/`) are optional.

### 4.1 `manifest.json`

```json
{
  "schemaVersion": 1,
  "generator": "shipcove-engine/0.1.0",
  "createdAt": "2026-12-14T09:58:00Z",
  "sourceUrl": "http://localhost:8881",
  "wpVersion": "6.7.1",
  "phpVersion": "8.2.12",
  "tablePrefix": "wp_",
  "db": {
    "format": "mysql-sql",
    "file": "database.sql",
    "charset": "utf8mb4",
    "collation": "utf8mb4_unicode_ci",
    "sha256": "<hex sha256 of database.sql>",
    "bytes": 1234567
  },
  "files": {
    "root": "wp-content/",
    "count": 1234,
    "bytes": 456789012,
    "checksums": "checksums.sha256",
    "checksumsSha256": "<hex sha256 of checksums.sha256>"
  }
}
```

Rules (validated by the server):

- `db` is left out of a files-only package (plugin 1.3.0, capability
  `files-only`); the package then has no `database.sql`, and having one is an
  error. `"db": null` is not the same as leaving it out and is refused. A
  package with neither a database nor any `wp-content/` file is refused.
- `schemaVersion` must be `1`. `db.format` must be `mysql-sql`, `db.file` must be
  `database.sql`, `files.root` must be `wp-content/`, `files.checksums` must be
  `checksums.sha256`.
- `sourceUrl` must be an absolute `http`/`https` URL with no query or fragment; a
  trailing slash is ignored. It is what the server searches for in the database.
- `tablePrefix` must match `^[A-Za-z0-9_]{1,20}$`.
- `wpVersion` and `phpVersion` are optional. When the version is not known,
  **leave the key out** (do not send `""` or `null`). When present, each must be a
  version string matching `^[0-9][0-9A-Za-z.+-]{0,30}$`. They are only used for
  warnings (package made with a newer WordPress or PHP than production).
- `charset` is `utf8mb4` or `utf8`; `collation` must belong to it.
- Manifest file at most 1 MiB.

### 4.2 `checksums.sha256`

Same format as `sha256sum` output: one line per file, `<64 lowercase hex><two spaces><path>\n`.
It lists **every file entry in the zip except `manifest.json` and itself**,
including `database.sql`. The server rejects the package if the list and the zip
contents differ in any way, and checks every hash while extracting.

### 4.3 `wp-content/` content rules

The server decides per path:

| Path | Action |
|---|---|
| `wp-content/{themes,plugins,mu-plugins,uploads,languages,fonts}/**` | Deployed. Each of these directories present in the package **replaces** the production directory as a whole. Directories absent from the package are left untouched. |
| `wp-content/index.php` | Deployed |
| `wp-content/db.php`, `object-cache.php`, `advanced-cache.php`, `wp-content/database/**`, `wp-content/cache/**`, `wp-content/upgrade/**` | Skipped with a warning (SQLite drop-in, caches) |
| `wp-content/plugins/shipcove-receiver/**`, `wp-content/mu-plugins/shipcove-*.php` | Skipped; the production copy is always kept |
| `wp-content/plugins/sqlite-database-integration/**` | Deployed, but removed from `active_plugins` (see §6.3) |
| `.php .phtml .php3-8 .phar .pht .phps .shtml .cgi .pl .py .sh .asp .aspx .jsp` files, `.htaccess`, `.user.ini`, `web.config` under `uploads/`, `languages/` or `fonts/` | Skipped with a warning (no executable code in media) |
| any other `wp-content/<name>` | Skipped with a warning |
| anything outside `wp-content/` other than the root files above (and `reuse.sha256`, §4.5) | **Rejected** |

The engine should exclude what is skipped anyway, to keep packages small.

### 4.4 Size limits (defaults; overridable by constants in `wp-config.php`)

| Limit | Default | Constant |
|---|---|---|
| Package (zip) size | 2 GiB | `SHIPCOVE_MAX_PACKAGE_BYTES` |
| Total uncompressed size | 8 GiB | `SHIPCOVE_MAX_UNCOMPRESSED_BYTES` |
| Number of entries | 200 000 | `SHIPCOVE_MAX_ENTRIES` |
| Compression ratio of an entry > 1 MiB | 200:1 | – |
| One SQL statement | 16 MiB (and below `max_allowed_packet`) | `SHIPCOVE_MAX_SQL_STATEMENT_BYTES` |
| Upload chunk size | min(8 MiB, ½ `post_max_size`), at least 256 KiB | `SHIPCOVE_CHUNK_BYTES` |

---

### 4.5 `reuse.sha256`: sending only changed files

Plugin 1.3.0, capability `delta-upload`. A client that knows what an earlier
publish put on the live site may leave unchanged files out of the zip and list
them in `reuse.sha256` instead, in the same format as `checksums.sha256`. The
manifest's `files` object then also has:

```json
"reuse": "reuse.sha256",
"reuseSha256": "<hex sha256 of reuse.sha256>",
"reuseCount": 4210,
"reuseBytes": 734003200
```

`files.count` and `files.bytes` still describe only the files in the zip, and
`checksums.sha256` does not list `reuse.sha256`. Every listed path must be one
the package could deploy (§4.3 action "Deployed"), may not also be in the zip,
and may not be inside a path that is a file. Its top folder counts as present
in the package, so it is replaced as a whole like any other (§4.3).

During `extract`, after the zip's files, the server copies each listed file from
the same path on the live site into the staging folder, hashing it as it reads
it. If one is missing, is a symlink, can't be read or has another SHA-256, the
job fails before anything goes live, with `untouched: true` and
`errorCode: "shipcove_delta_stale"`; the client should then publish again with
every file in the zip. A copied file is a real copy (never a link), so the
backup of the folders moved aside stays exactly what was live.

The client decides what to leave out. Shipcove's engine remembers, per target,
the SHA-256 of every file its last successful publish put live, and forgets it
after a rollback or a resumed job. A wrong guess only costs the second upload.
Without the capability, a client sends every file; an older plugin refuses a
`reuse.sha256` at the top level of the zip.

## 5. `database.sql` dialect

The engine must produce MySQL-compatible SQL from Studio's SQLite database
(for example via the SQLite Database Integration plugin's `wp sqlite export`, or
its own converter). Studio's database is **SQLite**; never assume MySQL.

The server imports the file statement by statement with its own parser and only
accepts this subset (anything else fails the job before production is touched):

- Statements end with `;` outside quotes/comments. `-- `, `#` and `/* */` comments are allowed.
- `SET …` session statements and mysqldump conditional comments (`/*!40101 … */;`)
  are **validated then ignored**; the server sets its own session
  (`NAMES <charset>`, `sql_mode='NO_AUTO_VALUE_ON_ZERO'`, `FOREIGN_KEY_CHECKS=0`, `UNIQUE_CHECKS=0`).
  The connection charset is `utf8mb4` (or `utf8` when `manifest.db.charset` is
  `utf8`), so the file must be written in that encoding; the engine does not
  need to emit `SET NAMES`.
  `SET GLOBAL`, `SET PASSWORD` and the like are rejected.
- `LOCK TABLES`, `UNLOCK TABLES`, `ALTER TABLE … DISABLE/ENABLE KEYS`,
  `START TRANSACTION`, `BEGIN`, `COMMIT` are ignored.
- `DROP TABLE [IF EXISTS] \`prefix…\`[, …]`
- `CREATE TABLE [IF NOT EXISTS] \`prefix…\` ( … ) [table options]`
  - `ENGINE` must be InnoDB, MyISAM or Aria (or absent). Every table is created as
    InnoDB in production, so the import can be resumed safely.
  - `DATA DIRECTORY`, `INDEX DIRECTORY`, `CONNECTION`, `CREATE TABLE … SELECT/LIKE` are rejected.
  - `FOREIGN KEY` constraints are removed (with a warning).
  - Generated (computed) columns, `CHECK` constraints, expression defaults
    (`DEFAULT (…)`) and function calls in column definitions are rejected, except
    `CURRENT_TIMESTAMP`/`NOW()` style defaults and `ON UPDATE CURRENT_TIMESTAMP`.
  - Version comments (`/*!… */`, `/*M!… */`) inside `CREATE TABLE` are rejected,
    except the harmless ones mysqldump writes: `DEFAULT ENCRYPTION='N'`,
    `INVISIBLE` and `STATS_PERSISTENT=0|1`.
  - A collation the server lacks (e.g. `utf8mb4_0900_ai_ci` on MariaDB) is mapped to
    `utf8mb4_unicode_ci` (or `utf8_unicode_ci`).
- `INSERT [IGNORE] INTO \`prefix…\` [(\`col\`, …)] VALUES (…), (…)` where values are
  only literals: `'strings'` (backslash or doubled-quote escapes, optional
  `_binary`/`_utf8mb4` introducer), numbers, `NULL`, `TRUE`/`FALSE`, `0x…`, `X'…'`, `b'…'`.
  `REPLACE INTO` is accepted with the same rules. No `SELECT`, `ON DUPLICATE KEY`, functions or expressions.
- Every table name must be back-quoted and start with `manifest.tablePrefix`.
  The plugin's own tables (`<prefix>shipcove_jobs`, `_log`, `_nonces`, `_hits`) are
  skipped if present; any other table, even one named `<prefix>shipcove_something`,
  is imported like the rest.

Use the `utf8mb4` charset. Keep each `INSERT` below ~1 MiB (the hard cap is
16 MiB and the server's `max_allowed_packet`). Write zero dates as
`'0000-00-00 00:00:00'` (allowed by the import session). Do not emit
`CREATE TRIGGER/VIEW/PROCEDURE/FUNCTION/EVENT`, `USE`, `CREATE DATABASE`,
`GRANT`, `LOAD DATA` or `SELECT`.

---

## 6. What the server does to the data

### 6.1 Table prefix

The package's tables (`tablePrefix`, e.g. `wp_`) are imported under a temporary
prefix and finally renamed to the production prefix (`$table_prefix` from the
production `wp-config.php`). Prefixed keys are renamed too:
`<src>user_roles` in options, and every `usermeta.meta_key` starting with the
source prefix (`wp_capabilities`, `wp_user_level`, …).

### 6.2 URL replacement

`sourceUrl` is replaced by the production `home` URL in every text column of every
imported table, including `guid`. Forms handled, each with any scheme:

| Form | Example source |
|---|---|
| plain | `http://localhost:8881` and `https://localhost:8881` |
| JSON-escaped | `http:\/\/localhost:8881` |
| URL-encoded | `http%3A%2F%2Flocalhost%3A8881` (any case) |
| protocol-relative | `//localhost:8881`, `\/\/localhost:8881` |

A match must not be followed by a letter, digit or `-`, or by a `.` that is
followed by a letter or digit. So `localhost:88810` and `localhost:8881.example`
are not touched, while a URL at the end of a sentence (`…localhost:8881.` or
`…localhost:8881.</p>`) is replaced. PHP-serialized values are parsed
(without `unserialize()`, so no objects are ever instantiated) and string lengths
are recomputed; nested serialized strings are handled. Serialized data that
cannot be parsed is left unchanged and counted in a warning. Base64-encoded or
otherwise encoded data is not changed.

Afterwards `siteurl` and `home` are set to the production values.

### 6.3 Settings kept from production

- The production `wp-config.php` is never touched.
- The plugin's own options are copied into the new options table: `shipcove_keys`
  (access keys), `shipcove_data_dir` and `shipcove_db_version`. Every other option,
  including any other option whose name starts with `shipcove_`, comes from the package.
- `active_plugins` gets the receiver added and `sqlite-database-integration/load.php` removed.
- `rewrite_rules` is deleted, and at the end of the job (deploy and rollback) the
  plugin leaves the option `shipcove_flush_rewrite`. The next request to the site,
  normally the client's `GET /deployments/{id}` right after the job, runs the new
  site's plugins and theme; on `wp_loaded` it takes that option (once) and does a
  full permalink flush, as *Settings → Permalinks → Save Changes* does: the
  rewrite rules are rebuilt with every post type and taxonomy, and on Apache or
  LiteSpeed the `# BEGIN WordPress` block in the site folder's `.htaccess` is
  written for the site's own path (lines outside that block are kept). The
  result is written to the job's log; if `.htaccess` cannot be written, the job
  gets a warning. OPcache is reset after the file swap.

### 6.4 Users

By default users come from the package (the Studio site's users and passwords).
With `options.preserveUsers: true` the production `users` and `usermeta` tables
are kept; posts keep their `post_author` IDs from the package, so author IDs must
exist in production.

### 6.5 Tables not in the package

On a deployment, production tables with the production prefix that the package
does not contain are left in place (logged). On a rollback they are removed (see
§3.8), because the backup is an exact copy. The plugin's own four tables
(`<prefix>shipcove_jobs`, `_log`, `_nonces`, `_hits`) are never touched.

---

### 6.6 Tables kept from production

With `options.keepTables`, `db_prepare` drops the package's copy of each named
table that production has, so the swap leaves production's table in place
(§6.5): rows added on the live site (comments, orders, form entries) survive
the deployment, with their IDs, and so do rows added while the deployment runs,
up to the swap. A named table production does not have comes from the package
as usual. There is no merging: the package's rows in a kept table are dropped.

Kept rows that point at another table by ID only match if the package has the
same IDs. Just before the `RENAME` in `swap` (the site is in maintenance then):

- `wc_orders`: WooCommerce reserves each order's ID with a `shop_order_placehold`
  row in `posts`. Production's placeholders are copied into the incoming
  `posts` and its `AUTO_INCREMENT` is raised past the highest order ID, so new
  posts and orders never share an ID. If a live order's ID is already used by a
  post in the package, the job fails in `db_prepare` (production untouched), and
  the check is repeated here.
- `comments`: each incoming post's `comment_count` is recounted from the kept,
  approved comments.
- Kept comments, Gravity Forms, Formidable and WPForms entries, and order items,
  that point at a post, form or product the published site does not have are
  counted and reported in `warnings`; the job still completes. So are kept
  comments and WPForms entries whose post ID exists in both but is a different
  post in the package (another `post_type` or `post_name`): WordPress shows
  them with the package's post.

The backup is taken as for any deployment and includes the kept tables, so a
rollback restores them as they were at the backup.

## 7. Backups, retention and cleanup

Before `swap`, the server dumps every production table with the production prefix
(except its own) to a SQL file. During `swap` the replaced `wp-content`
directories are moved (not copied) into the backup. A backup is therefore
"the database dump + the old directories". The 3 most recent backups are kept
(`SHIPCOVE_KEEP_BACKUPS`), counting the backup of the job that just finished;
older ones are deleted after each successful job, as are
failed/cancelled job files and uploads idle for 24 hours.

Storage location: `SHIPCOVE_DATA_DIR` if defined; otherwise `../private/shipcove`
next to the WordPress root when that directory exists and is on the same
filesystem (the `private` folder that Plesk and some other panels create is outside the
web root). A site installed
in a subfolder of the document root gets its own folder there instead,
`private/shipcove-<folder>-<6 hex>`, so two sites on one domain never share
backups. Otherwise
`wp-content/shipcove-data-<random>/` protected by `.htaccess`, `web.config` and
`index.php`, with dumps stored as `.sql.php` files that start with
`<?php exit; ?>` so a web server that ignores `.htaccess` (nginx) still cannot
serve them.

---

## 8. Old names (WPShip, before the rename)

Shipcove was called WPShip up to app 0.5.0 and plugin 1.0.6. The wire format
did not change, only names. So that apps and sites on either side of the
rename keep working, plugin 1.1.0 and app 0.6.0 also accept the old names:

| | Shipcove | Also accepted (WPShip) | Who accepts it |
|---|---|---|---|
| REST namespace | `/shipcove/v1` | `/wpship/v1` | plugin: every route is served under both |
| Auth headers | `X-Shipcove-*` | `X-WPShip-*` | plugin: all four from one family; the new one wins |
| Path in the string to sign | `/shipcove/v1/…` | `/wpship/v1/…` | plugin: the path as requested (§2) |
| Connection string prefix | `shipcove1.` | `wpship1.` | app and engine (same payload) |
| `wp-config.php` constants | `SHIPCOVE_*` | `WPSHIP_*` | plugin; the new name wins |
| Environment variables | `SHIPCOVE_*` | `WPSHIP_*` | engine CLI, app, installer scripts |
| Error codes | `shipcove_*` | `wpship_*` | engine reads `wpship_x` as `shipcove_x` |

On `/wpship/v1` the plugin answers with the old names an older app checks:
`"plugin": "wpship-receiver"` in `GET /status` and error codes that start
with `wpship_`, at any depth of the body. If WPShip Receiver itself is
loaded on the same site (loaded before Shipcove Receiver), Shipcove Receiver
leaves `/wpship/v1` to it.

A Shipcove app does not fall back to `/wpship/v1`: against a site with only
WPShip Receiver it reports `PLUGIN_NOT_FOUND` and asks for Shipcove Receiver.

**Moving in.** On activation, Shipcove Receiver deactivates WPShip Receiver
(without running its deactivation code) and copies, without changing or
deleting the originals: the `wpship_keys` option (merged; a key ID that
already exists keeps Shipcove's), `wpship_flush_rewrite`, the rows of the
`wpship_jobs`, `wpship_log`, `wpship_nonces` and `wpship_hits` tables
(`INSERT IGNORE`, ids kept), the `wpship-maintenance.flag` and
`wpship-active.flag` files, and each `jobs/<id>` and `backups/<id>`
folder of the old data folder. Folders are copied to `<id>.migrating` and
renamed when complete, a few seconds at a time (activation, wp-admin screens,
the daily cleanup) and never while a job runs. Until a backup is copied, a
rollback of it answers `409 shipcove_busy`. Progress is kept in the
`shipcove_legacy_migration` option. The old data folder is not reused, because
deleting WPShip Receiver deletes it, except when only `WPSHIP_DATA_DIR` is
set: then both plugins use that folder and nothing is copied.

Access keys are stored encrypted with a key derived from the site's salts and
the label `wpship-keys-v1`. The label keeps its old name so copied keys
still decrypt.

The old plugin's tables and options are kept out of backups and swaps like the
plugin's own (`Shipcove_DB::OWN_TABLES`, `OWN_OPTIONS`), so a publish never
replaces them, and a package's `plugins/wpship-receiver/` and
`mu-plugins/wpship-*.php` are skipped like the receiver's own (§4.3).

## 9. Exports: pulling the live site into Studio

Plugin 1.3.0, capability `export`. The app can replace a WordPress Studio site
with a copy of the live site. The live site builds one archive of its database
and `wp-content`, made ready for that Studio site, and the app downloads it in
parts. Nothing on the live site changes, and an export is not a deployment: it
is never listed by `GET /deployments`, `GET /deployments/{id}` answers `404` for
it, and it can't be rolled back. While an export is open (`exporting` or
`exported`), the server refuses other jobs with `409 shipcove_busy`, as for any
open job.

### 9.1 `POST /exports`

```json
{ "targetUrl": "http://localhost:8881", "tablePrefix": "wp_", "uploads": true }
```

- `targetUrl`: the Studio site's address. Every copy of the live address in the
  database becomes this one (the same replacement as §6.2, in the other
  direction), and `siteurl` and `home` are set to it.
- `tablePrefix`: the Studio site's table prefix (`^[A-Za-z0-9_]{1,20}$`). Tables,
  the `<prefix>user_roles` option and `<prefix>…` user meta keys are renamed
  to it.
- `uploads` (default `true`): `false` leaves `wp-content/uploads` out.

`201` with the export (§9.2). `400 shipcove_unsupported` on Multisite;
`409 shipcove_busy` while another job is open.

### 9.2 `POST /exports/{id}/run` and `GET /exports/{id}`

`run` works for one time slice (like `apply`, §3.5) and answers the export;
call it until `done` is `true`. `202` with `"busy": true` means another request
holds the lock; wait and call again. `GET` answers the same object with
`logs` (`?logsAfter=&logLimit=`, as in §3.6).

```json
{
  "id": "…", "kind": "export", "status": "exporting", "step": "dump",
  "progress": 0.42, "done": false, "message": "Exporting the database (1200 rows so far).",
  "lastLogId": 17, "error": null, "createdAt": "…",
  "sourceUrl": "https://example.com", "targetUrl": "http://localhost:8881", "warnings": []
}
```

Steps: `preflight` (free disk space for the archive), `scan` (the files a
publish would deploy, §4.3, from `wp-content`), `dump`, `pack`, `finish`.
Statuses: `exporting` → `exported` (the archive is ready) → `completed` (the
app ended it with `DELETE`), or `failed` or `cancelled`. When `exported`, the
object has `archive`:

```json
{ "bytes": 52428800, "checksumsSha256": "…", "files": 812, "filesBytes": 48000000,
  "tables": 14, "dbBytes": 3900000, "dirs": ["plugins", "themes", "uploads"] }
```

An export left `exported` for a day is cancelled by the daily cleanup and its
file deleted.

### 9.3 `GET /exports/{id}/download?offset=&length=`

Part of the archive, at most 4 MiB (`length` is capped). `409 shipcove_bad_state`
before `exported`; `410 shipcove_export_gone` when the file is no longer there.

```json
{ "offset": 0, "length": 4194304, "total": 52428800, "sha256": "…", "data": "<base64>" }
```

`sha256` is of the bytes in this part. A client checks it, and asks again for
a part that doesn't match.

### 9.4 `DELETE /exports/{id}`

Ends the export and deletes its archive: `exported` becomes `completed`,
`exporting` becomes `cancelled`. Answers the export.

### 9.5 The archive

A POSIX tar file (ustar, with pax headers for long or non-ASCII names and
files over 8 GiB), in this order:

- `database.sql`: the §5 dialect, with every table of the live site except
  Shipcove's own (`Shipcove_DB::OWN_TABLES`), renamed to `tablePrefix`. Left out:
  `shipcove_*` and `wpship_*` options and `rewrite_rules` (WordPress rebuilds
  it). The receiver plugin is taken out of `active_plugins`.
- `wp-content/…`: the files a publish of the live site would deploy (§4.3),
  without `uploads/` when `uploads` is `false`. The receiver plugin's folder is
  not included.
- `checksums.sha256`: `<sha256>  <path>` for `database.sql` and every file.
- `manifest.json`: `schemaVersion` 1, `kind` `"export"`, `sourceUrl`,
  `targetUrl`, `tablePrefix`, `sourcePrefix`, `wpVersion`, `phpVersion`,
  `dirs`, `files` (`count`, `bytes`), `db` (`file`, `tables`, `bytes`),
  `checksums` and `checksumsSha256` (the hash of `checksums.sha256`, also given
  in `archive`).

Before it changes the Studio site, the app checks `checksums.sha256` against
`checksumsSha256` and every file against `checksums.sha256`. It refuses any
path that is absolute, has `..`, or is not `database.sql`, `checksums.sha256`,
`manifest.json` or a file inside one of the `wp-content` folders a package may
hold (§4.3).

---

## Changelog

- **v1, revision 7** (2026-12-22), additive: exports, for pulling the live site
  into a WordPress Studio site (§9); capability `export`; new job kind
  `export` with statuses `exporting` and `exported`, never listed with
  deployments. Plugin 1.3.0.

- **v1, revision 6** (2026-12-22), additive: a package may leave out files the
  live site already has and list them in `reuse.sha256` (§4.5); capability
  `delta-upload`; failed jobs report `errorCode`, `shipcove_delta_stale` when a
  listed file differs on the live site (§3.5, §3.6). Plugin 1.3.0.

- **v1, revision 5** (2026-12-22), additive: a package may leave out the
  database (`db` left out of the manifest, no `database.sql`) for a files-only
  publish; capability `files-only`; jobs report `scope` and `backup.database`;
  files-only jobs and their rollbacks skip the database steps (§3.5, §3.6,
  §4, §4.1). Plugin 1.3.0.

- **v1, revision 4** (2026-12-21), additive: `options.keepTables` on
  `POST /deployments`, the `keep-tables` capability and
  `409 shipcove_keep_unsupported` (§3.2, §6.6). Plugin 1.2.0.
- **v1, revision 3** (2026-12-18), no wire changes: renamed from WPShip to
  Shipcove (namespace, headers, connection prefix, error codes); the old names
  are still accepted (§8). The test vector in §2 now uses `/shipcove/v1`.
- **v1** (2026-12-14): first version. Changes from the coordinator's draft:
  manifest gains `db.sha256`, `db.bytes` and the `files` object with a separate
  `checksums.sha256`; chunks accept `PUT` or `POST`; `apply` is client-driven
  (call repeatedly) instead of server-side async; rollback creates a new job that
  is driven with `apply`; added `DELETE /deployments/{id}` and `options.preserveUsers`;
  defined the accepted SQL subset (§5) and content rules (§4.3).
- **v1, revision 2** (2026-12-14), no wire changes for a correct client:
  - Signature checked once per HTTP request (fixes false replays and the
    15-minute lockout caused by WordPress's `Allow` header); test vector added (§2).
  - `GET /status` gains `problems`; `apply` returns `warnings` (§3.1, §3.5).
  - `wpVersion`/`phpVersion` optional: omit when unknown (§4.1).
  - Import connection is `utf8mb4` from `manifest.db.charset` (§5).
  - Stricter `CREATE TABLE` checks: no generated columns, `CHECK`, expression
    defaults or version comments (§5). Only the plugin's four own tables are skipped.
  - URL followed by a sentence-ending full stop is now replaced (§6.2).
  - Only `shipcove_keys`, `shipcove_data_dir` and `shipcove_db_version` are kept from
    production; other `shipcove_*` options come from the package (§6.3).
  - Rollback removes tables created after the backup (§3.8, §6.5).
  - Problems during `cleanup` after go-live are warnings, not a revert (§3.5).
  - Backup retention counts the job that just finished (§7).
