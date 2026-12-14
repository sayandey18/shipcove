# WPShip setup guide

WPShip publishes a site you built in **WordPress Studio** on your Windows PC to a
WordPress site hosted on **Plesk**, over HTTPS. It does not use SSH or FTP. It has
two parts:

- **WPShip for Windows**, the desktop app you publish from.
- **WPShip Receiver**, a WordPress plugin you install once on each Plesk site.
  It accepts signed uploads, keeps a backup of production before every deploy,
  and can roll back.

The whole flow, once set up:

1. Build or edit the site in Studio.
2. Open WPShip, pick the Studio site and the Plesk site, press **Publish to Plesk**.
3. WPShip exports the Studio site, uploads it in signed chunks, and the plugin
   backs up production, imports the database, rewrites URLs and swaps the new
   site in. If anything goes wrong before the swap, production is not touched.

> Publishing **replaces** the production site's content, theme, plugins and
> uploads with the Studio site's, and by default its users too (see
> [Users and passwords](#users-and-passwords)). Changes made directly on
> production since the last publish (new orders, comments, form entries) are
> overwritten. WPShip is for sites whose source of truth is Studio.

---

## 1. Prepare the Plesk site

You need a WordPress site already installed on the Plesk domain (Plesk's
WordPress Toolkit or a manual install both work), reachable over **HTTPS** with
a valid certificate (Plesk → *SSL/TLS Certificates* → Let's Encrypt is fine).

### 1.1 Check PHP settings

In Plesk, open the domain → **PHP Settings** (on newer Plesk versions:
*Dashboard → PHP*). Recommended values:

| Setting | Minimum | Recommended | Why |
|---|---|---|---|
| PHP version | 7.4 | 8.1 or newer | The plugin is tested on 7.4, 8.1 and 8.3 |
| `memory_limit` | 128M | 256M | Database import and URL rewriting |
| `max_execution_time` | 30 | 60 | Each step runs for about 20 seconds |
| `post_max_size` | 8M | 32M–64M | Upload chunk size is half of this, capped at 8 MiB |
| `upload_max_filesize` | 2M | 32M | Not used by WPShip's chunks, but keep it ≥ your largest media file for normal WordPress use |

Small limits still work: WPShip splits the package into chunks the server can
accept. They only make publishing slower. The end-to-end tests deliberately run
the target with `upload_max_filesize = 2M` and `post_max_size = 8M`.

### 1.2 Check disk space

A deploy needs room for the uploaded package, a staging copy, and the backup of
production. Plan for about **three times the size of the site** in free space.
The plugin checks this before it starts and stops with a clear message if there
isn't enough. It keeps the **3 most recent backups**.

### 1.3 Things in Plesk that can block WPShip

- **Web Application Firewall (ModSecurity)**: it can reject the binary chunk
  uploads. If uploads fail with HTTP 403 and an error that does not start with
  `wpship_`, open the domain → *Web Application Firewall* and either switch it
  to *Detection only* while you publish, or switch off the rule ID that appears
  in the domain's error log.
- **nginx body limit**: Plesk's default `client_max_body_size` is large enough
  for WPShip's chunks (at most 8 MiB). Only change it if you lowered it.
- **Security plugins** (Wordfence, Solid Security, etc.) that block or rate
  limit the REST API: allow requests to `/wp-json/wpship/v1/`.
- **HTTP basic authentication / password-protected directories** on the whole
  site: WPShip does not send basic-auth credentials, so exclude `/wp-json/`.

---

## 2. Install the WPShip Receiver plugin

1. Get `wpship-receiver.zip` (it is in the WPShip release, and the Windows app
   also ships a copy: *Help → Save receiver plugin ZIP*, if your app version has it).
2. In the Plesk site's wp-admin: **Plugins → Add New Plugin → Upload Plugin**,
   choose the ZIP, **Install Now**, then **Activate**.
   (Plesk's *WordPress Toolkit → Plugins → Upload* does the same.)

### 2.1 Create an access key

1. In wp-admin open **Settings → WPShip**.
2. Create a key. Give it a name you will recognize, for example `Arun's laptop`.
3. The key is shown **once**, as a **connection string** starting with
   `wpship1.` and as three separate fields (site URL, key ID, secret). Copy the
   connection string now. If you lose it, revoke the key and create a new one.

The secret never leaves your PC except as an HMAC signature on each request.
The plugin stores it encrypted with keys derived from the site's `AUTH_KEY` and
`SECURE_AUTH_KEY` salts. **If those salts change** (some security tools rotate
them), existing keys stop working; create a new key.

You can revoke a key at any time on the same page. Create one key per computer,
so you can revoke one without affecting the others.

### 2.2 Optional `wp-config.php` settings

Most sites need none of these. Add them in Plesk's File Manager, above the
line `/* That's all, stop editing! */`.

| Constant | Use |
|---|---|
| `WPSHIP_DATA_DIR` | Where packages and backups go. By default the plugin uses Plesk's `private` folder next to the web root when it exists, so backups are outside the web root. |
| `WPSHIP_KEEP_BACKUPS` | How many backups to keep (default 3). |
| `WPSHIP_MAX_PACKAGE_BYTES` | Largest package accepted (default 2 GiB). |
| `WPSHIP_TRUST_FORWARDED_PROTO` | Only if a proxy in front of WordPress hides HTTPS from PHP and the plugin answers `wpship_https_required` even though you use `https://`. |

Never set `WPSHIP_ALLOW_INSECURE` on a live site; it allows the API over plain
HTTP and exists only for local testing.

---

## 3. Install WPShip for Windows

1. Download `WPShip-Setup-<version>.exe` from the release (or from the
   `wpship-windows-installer` artifact of a CI run).
2. Run it. The installer is **not code-signed yet**, so Windows SmartScreen
   shows *Windows protected your PC*. Choose **More info → Run anyway** only if
   you downloaded it from your own repository's release or CI run.
3. Choose per-user install (no admin rights needed) and the folder.

WPShip stores its settings in `%APPDATA%\WPShip`. Secrets are encrypted with
Windows' per-user protection (DPAPI, through Electron `safeStorage`), so they
can only be read by your Windows account on that PC.

WordPress Studio must be installed and the site must exist in Studio. WPShip
finds Studio sites automatically; you can also add a site folder by hand.

---

## 4. Add your Plesk site to WPShip

1. In WPShip, add a target (Plesk site).
2. Paste the connection string from step 2.1, or enter the site URL, key ID and
   secret separately.
3. WPShip calls the site's `/status` endpoint to check the key, HTTPS, plugin
   version and server limits, and shows any problems (for example low disk
   space or an old PHP version).

You can save several Plesk sites and pick one when you publish.

---

## 5. Publish

1. Pick the Studio site and the Plesk target.
2. Press **Publish to Plesk** and confirm.
3. WPShip shows each step with live progress and log lines:

| Step | What happens | Production affected? |
|---|---|---|
| Export | The Studio site is exported: `wp-content` files and a MySQL-compatible SQL dump made from Studio's SQLite database | No |
| Upload | The package is uploaded in signed chunks | No |
| Verify | The plugin checks the package's size, SHA-256 and every file checksum | No |
| Import | Database imported into temporary tables, URLs rewritten | No |
| Backup | Production tables dumped | No |
| Swap | Maintenance mode for a few seconds while folders and tables are swapped | **Yes** |
| Cleanup | Old tables and staging files removed | No |

If a step before **Swap** fails, the temporary data is deleted and production
is untouched. If **Swap** itself fails, every change is reversed.

Keep WPShip open until the publish finishes: the app drives each step, and the
server does no work in the background. If the app is closed mid-publish, the
job pauses; reopening WPShip and resuming continues it. The site leaves
maintenance mode on its own after 30 minutes at most.

### What is copied

- The database (posts, pages, settings, menus, widgets, users).
- `wp-content/themes`, `plugins`, `mu-plugins`, `uploads`, `languages`, `fonts`
  as present in Studio. Each **replaces** the production folder as a whole.

### What is not copied

- `wp-config.php`, `.htaccess` and WordPress core files on production stay as they are.
- Studio's SQLite drop-in (`wp-content/db.php`) and database folder.
- The WPShip Receiver plugin on production (it is always kept, with its keys).
- Caches and executable files inside `uploads/`, `languages/` and `fonts/`.

### URLs

Studio's site URL (for example `http://localhost:8881`) is replaced with the
production URL everywhere in the database, including inside serialized data,
JSON-escaped and URL-encoded forms.

### Users and passwords

By default production's users are replaced by the Studio site's users, so you
log in to production with your **Studio** admin username and password after a
publish. If production has its own users (customers, editors) you want to
keep, turn on the *keep production users* option when publishing. Posts keep
their author IDs, so the authors must exist on production in that case.

---

## 6. Roll back

WPShip lists past deployments for each target with their status. Choose a
completed deployment and **Roll back** to restore the site as it was **just
before** that deployment: database, themes, plugins and uploads. A rollback is
itself backed up, so it can be undone by rolling back the rollback.

Only the 3 most recent backups are kept (change with `WPSHIP_KEEP_BACKUPS`).

---

## 7. Updating

- **Plugin**: upload the new `wpship-receiver.zip` in wp-admin (WordPress offers
  to replace the installed version). Keys and history are kept.
- **App**: run the new installer over the old one. Saved targets are kept.

The app checks the plugin's protocol version and tells you if one of the two
needs updating.

See also: [Troubleshooting](TROUBLESHOOTING.md), [Security notes](SECURITY.md),
[Known limitations](KNOWN-LIMITATIONS.md), [Testing](TESTING.md).
