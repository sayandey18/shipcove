# Shipcove Receiver (WordPress plugin)

The part of Shipcove that runs on your live WordPress site, on any host:
Plesk, cPanel or another control panel. The Shipcove desktop app
sends it a package (your WordPress Studio site's files and database); the plugin
checks it, backs up the live site, switches the new version in, and can roll it
back. The wire protocol is in [`docs/PROTOCOL.md`](../docs/PROTOCOL.md).

## Install it on your live site

1. Download `dist/shipcove-receiver-1.1.0.zip` from this repository.
2. In your site's WordPress admin: **Plugins → Add New → Upload Plugin**, choose
   the ZIP, then **Activate**.
3. Open **Settings → Shipcove**. Under **Server checks** on the **Status** tab
   there should be no problems listed. If there are, each one says what to
   change.
4. On the **Access keys** tab click **Create access key** and copy the connection string (it starts with
   `shipcove1.`). It is shown only once. Paste it into the desktop app.

To stop the desktop app from deploying, revoke its key on the **Access keys** tab.

### Hosting notes

Shipcove needs only WordPress, PHP and HTTPS, so it works the same under any
control panel. The notes below name where things are in Plesk and cPanel.

- **HTTPS is required.** Turn on a free certificate before connecting (Plesk:
  SSL/TLS Certificates, Let's Encrypt; cPanel: SSL/TLS Status, AutoSSL).
  Plain HTTP requests are refused.
- **Where backups go.** When the domain has a `private` folder next to its web
  root (Plesk makes one next to `httpdocs`), the plugin uses `private/shipcove`
  automatically, which the web server cannot serve. Otherwise (cPanel's
  `public_html` has none) it uses a protected folder inside `wp-content`. To
  choose another place add
  `define( 'SHIPCOVE_DATA_DIR', '/path/outside/the/web/root' );` to `wp-config.php`.
- **WordPress in a subfolder** (for example `https://example.com/projects/site`,
  with other sites in folders beside it) works the same way. Use the full
  address, folder included, in the desktop app (the connection string already
  has it). Each site keeps its backups in its own folder inside the domain's
  `private` folder, such as `private/shipcove-projects-site-1a2b3c`. Each site
  needs its own copy of the plugin and its own access key.
- **Upload size.** Packages are sent in pieces of half of PHP's `post_max_size`
  (at most 8 MB), so the PHP upload limits in your control panel do not need changing.
- **Web application firewall.** If ModSecurity or a security plugin blocks the
  requests, the desktop app shows an error that does not start with `shipcove_`.
  Allow `/wp-json/shipcove/v1/` (or `?rest_route=/shipcove/v1/`) for the site.
  If `PUT` requests are blocked, the app falls back to `POST` by itself.
- **Behind a proxy that ends HTTPS** (e.g. Cloudflare in flexible mode), add
  `define( 'SHIPCOVE_TRUST_FORWARDED_PROTO', true );` only if the proxy always sets
  `X-Forwarded-Proto`.

### Settings you can add to `wp-config.php` (all optional)

| Constant | Default | What it does |
|---|---|---|
| `SHIPCOVE_DATA_DIR` | `private/shipcove` next to `httpdocs` when it exists (`private/shipcove-<folder>-<id>` for a site in a subfolder) | Where packages and backups are stored |
| `SHIPCOVE_KEEP_BACKUPS` | `3` | How many backups to keep |
| `SHIPCOVE_CHUNK_BYTES` | half of `post_max_size`, at most 8 MB | Size of each upload piece |
| `SHIPCOVE_STEP_SECONDS` | `20` | Work done per request, in seconds (min 5) |
| `SHIPCOVE_MAX_PACKAGE_BYTES` | 2 GB | Largest package accepted |
| `SHIPCOVE_MAX_UNCOMPRESSED_BYTES` | 8 GB | Largest unpacked size accepted |
| `SHIPCOVE_MAX_ENTRIES` | 200000 | Most files in a package |
| `SHIPCOVE_TRUST_FORWARDED_PROTO` | off | Trust `X-Forwarded-Proto: https` |
| `SHIPCOVE_ALLOW_INSECURE` | off | Allow plain HTTP. **Only for local testing.** |

## What a deployment does

1. Checks the package: every path stays inside `wp-content/`, no symlinks, no
   encrypted or oversized entries, every file matches `checksums.sha256`, and the
   database file only contains plain table definitions and data.
2. Unpacks the files to a staging folder and imports the database into
   temporary tables. The live site is not touched yet.
3. Replaces the Studio address with the live address everywhere, including
   inside serialized PHP data and JSON, keeping serialized lengths correct.
4. Backs up the live database and switches the new tables and folders in (the
   site is in maintenance mode for a few seconds).
5. Keeps the live `wp-config.php`, this plugin, its access keys, and turns off the
   SQLite integration plugin that Studio uses.

Long jobs are split into short steps, so they work within PHP time limits, and
they continue where they stopped if a request is cut off.

## Tests

```
composer test        # or: php tests/unit/run.php
```

Unit tests (229) cover package checks (zip-slip, symlinks, zip bombs, checksum
mismatches and more), the SQL reader and importer rules, URL replacement in
serialized and JSON data, and the signing test vector.

```
WP_CORE_DIR=/path/to/wordpress DB_USER=… DB_PASS=… DB_PROD=… DB_SRC=… \
  bash tests/e2e/run.sh
```

The end-to-end test installs two real WordPress sites on a real MySQL or
MariaDB server, builds real packages with `tools/make-package.php`, and drives
the API over HTTP with the signed client in `tools/shipcove-client.php`. It checks
84 things, including bad signatures, replayed requests, rate limiting, HTTPS
enforcement, every kind of bad package, refused SQL, a full deployment with URL
replacement, rollback to an exact copy, rolling back the rollback, keeping
production users, history and backup retention. It then kills the web server in
the middle of a large import and checks that the job resumes and finishes with
every row intact. `tests/wp/auth-check-twice.php` runs inside WordPress.

Build the ZIP: `bash scripts/build-zip.sh` (output in `dist/`, identical bytes
each time for the same source).

## Known limits

- Tested on WordPress 6.8.3 and 7.2, PHP 8.3 and MariaDB 10.11 with PHP's built-in web
  server, and by the project's owner on a real Plesk server. Not yet run by the
  test suite on a real control panel (Apache or nginx, PHP-FPM, ModSecurity).
- Single sites only; WordPress multisite is not supported.
- `wp-content` must be in the standard place; custom `WP_CONTENT_DIR`,
  `UPLOADS` or plugin folders are not supported.
- Addresses inside binary (BLOB) columns and inside base64 or other encoded data
  are not replaced.
- Database foreign keys are removed on import (WordPress does not use them).
- Users come from the package unless the app asks to keep the live users; then
  post authors must exist on the live site.
- Folders in the package (themes, plugins, uploads) replace the live ones
  completely; anything only on the live site in those folders moves to the backup.
- A single very large file must unpack within one step (20 seconds by default).
- Backups need free disk space roughly equal to the database size; replaced
  folders are moved, not copied.
