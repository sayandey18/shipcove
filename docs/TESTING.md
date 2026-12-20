# Testing

## Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and `shipcove/**` branches
and on pull requests:

| Job | Runs on | What it does |
|---|---|---|
| Engine | Ubuntu, Windows | `npm ci`, lint, type-check, unit tests, build in `engine/` |
| App | Ubuntu, Windows | Same in `app/` (after building the engine) |
| Plugin | PHP 7.4, 8.1, 8.3 | `php -l` on every file, the plugin's unit tests (`php plugin/tests/unit/run.php`), checks the committed ZIP matches a fresh build, builds `shipcove-receiver.zip` (artifact `shipcove-receiver-plugin`) |
| End-to-end | Ubuntu: SQLite plugin v3.2.1 and v2.2.23 on MySQL 8.0, v3.2.1 on MariaDB 10.11, and v3.2.1 driven through the desktop app | The full suite below |
| Windows installer | Windows | Builds the NSIS installer with the engine bundled and its update files `latest.yml` and `.blockmap` (artifact `shipcove-windows-installer`), installs it silently, launches it and checks the engine is wired, Windows secret storage works, the app knows it was installed by the installer and a real update check against GitHub Releases ends in a known state, then uninstalls it |
| Linux packages | Ubuntu 24.04 | Builds the `.deb` and AppImage with the engine bundled (artifact `shipcove-linux-packages`). Installs the `.deb` with Ubuntu's AppArmor restriction on user namespaces left on, so the profile the `.deb` installs is what lets the sandbox start. Launches it from `/usr/bin/shipcove` in a session with an unlocked GNOME keyring and a stand-in home folder holding Studio's `~/.studio/config.json` and a site in `~/Studio`, and checks the engine is wired, the keyring is used (not `basic_text`), the plugin ZIP is bundled and the site is listed. Removes the `.deb`. Then the same launch check for the AppImage, with the restriction off as on Fedora or Debian. Each launch also checks that the app knows how it was installed (`.deb` or AppImage) and runs a real update check against GitHub Releases. `latest-linux.yml` is kept with the packages. Screenshots in `shipcove-linux-smoke-screenshots` |

| Website | Ubuntu | In `web/`: lint, type-check, unit tests, the Shipcove Site plugin's syntax check and tests, a build without WordPress, then Playwright and accessibility checks in Chromium, Firefox and WebKit |
| Website with WordPress | Ubuntu | Starts the Docker WordPress with the approved content, builds against it, sends a contact message and checks that an edit in WordPress reaches the page |
| CI passed | Ubuntu | One check that sums up every job above |

A job is skipped if its component's folder is missing. The end-to-end run driven through the desktop app is its own job, `e2e-app`.

## End-to-end suite

Requirements: Docker with Compose v2, Node 22, Python 3, `git`, `openssl`,
`curl`, `unzip`, and PHP + Composer if the plugin ZIP must be built.

```bash
cd engine && npm ci && npm run build && cd ..
node e2e/run.mjs                 # full run, writes e2e/work/report.json
node e2e/run.mjs --env-only --keep   # just build both sites and leave them running
SQLITE_PLUGIN_VERSION=v2.2.23 node e2e/run.mjs   # older Studio database layout
E2E_DB_IMAGE=mariadb:10.11 node e2e/run.mjs     # MariaDB as the production database
SHIPCOVE_PLUGIN_ZIP=/path/to/shipcove-receiver.zip node e2e/run.mjs
# Press the desktop app's own buttons (build app/ first; Linux needs
# xvfb, gnome-keyring and dbus):
e2e/scripts/with-desktop.sh node e2e/run.mjs --via-app
```

### What it sets up

- **Source ("Studio") site**: WordPress 7.2 on SQLite through the official
  [SQLite Database Integration](https://github.com/WordPress/sqlite-database-integration)
  plugin, laid out like a Studio site (plugin in `wp-content/mu-plugins`,
  generated `wp-content/db.php` drop-in, database under `wp-content/database/`),
  served at `http://localhost:8881`. The site folder is `e2e/work/source-site`.
  It is seeded with: a child theme, an active custom plugin, pretty permalinks,
  URLs in post content (plain and JSON-escaped), in post meta, in serialized
  post meta and in a serialized option holding nested arrays and an object,
  a 3.6 MB image (above the target's 2 MB `upload_max_filesize`) and a small
  JPEG with generated sizes, a featured image, Unicode/emoji/quotes/backslash
  content, a second user, and a post of a custom post type that the custom
  plugin registers (`/books/<slug>/`, with a `/books/` archive).
- **Target (live) site**, set up like a typical Plesk host: WordPress on MySQL 8.0 behind nginx with TLS
  (a throwaway CA generated per run; certificate checks stay on), Plesk-like
  PHP limits (`upload_max_filesize 2M`, `post_max_size 8M`), at
  `https://localhost:8443`, seeded with a production-only post, its own admin
  password and a production-only editor account. It is on Plain permalinks and
  its `.htaccess` holds only a host rule of its own, no WordPress block (the
  WordPress image's ready-made one is replaced), as on a real server.
  `E2E_DB_IMAGE` switches the database to MariaDB.
- The receiver plugin is installed **from the ZIP** and an access key is
  created with the plugin's own code.

The SQLite plugin is matrixed over **v2.2.23** (database at
`wp-content/database/.ht.sqlite`, the layout of most existing Studio sites) and
**v3.2.1** (database in a randomly named subfolder, recorded in
`wp-content/database/db-path.php`).

### What it checks

After the deploy, by reading the target's database through WordPress, its
files on disk and its pages over HTTPS:

- target still on MySQL; Studio's SQLite drop-in not copied
- `siteurl`/`home`, title, tagline, theme, child-theme file hash, permalinks
- custom plugin present and active; receiver plugin still active
- exact set of posts/pages; production-only post gone
- URLs rewritten in content (plain and JSON-escaped), meta, serialized meta and
  a serialized option, which still unserializes
- no `localhost:8881` left in any text column of any table (GUIDs included)
- Unicode content byte-identical
- every media file and generated size byte-identical, including the one above
  the upload limit; served correctly over HTTPS
- pages and pretty permalinks load, including the custom post type and its
  archive, with nobody saving *Settings → Permalinks*; plugin shortcode renders
- `.htaccess` got WordPress's block and kept the host's own rule

Negative cases, using an independent protocol client (`e2e/lib/client.mjs`),
each followed by a check that the target did not change: wrong secret, unknown
key, stale timestamp, replayed nonce, body changed after signing, plain HTTP,
and tampered packages (flipped byte with the original checksum, modified file
with stale checksums, unlisted extra file, `..` path, file outside `wp-content/`).

The receiver plugin's own WordPress tests (`plugin/tests/wp/*.php`, such as
the regression test for the sign-in lockout) run inside the target site.

Then history and rollback: the deploy is listed as completed with a backup;
rolling it back restores posts, options, theme/plugin folders and media, and
the receiver plugin stays active.

Last, a second deploy with **Keep production's user accounts** on (the app's
default): content matches Studio, production's accounts, emails, roles and
password hashes are unchanged, the production passwords still sign in and the
Studio admin password does not, every post author exists, the site serves over
HTTPS; then that deploy is rolled back too.

Then WordPress in a **subfolder** of the same domain
(`https://localhost:8443/projects/triztek`, its own tables in the same
database, its own copy of the plugin and key), next to the main site, on Plain
permalinks with no `.htaccess` of its own. After a deploy, a post, a page, the
custom post type and its archive must be served by the subfolder site (not the
parent folder's) and its `.htaccess` must have `RewriteBase /projects/triztek/`
and keep the host's rule. Then a second deploy, the WordPress block is taken
out of `.htaccess`, and the second deploy is rolled back: the same links must
work again by themselves.

With `--via-app`, both deploys and both rollbacks are done by the desktop app:
the suite pastes the connection string into **Add target**, saves it (the
secret goes to the OS keyring), tests the connection, picks the site and target
on **Publish**, sets the *Keep production's user accounts* box, presses
**Publish to live site** and **Publish now**, and later **Roll back** on
**History**. Screenshots are saved in `e2e/work/app-screens/`.

Every check is reported as `pass`, `fail`, `untested` or `known-limitation`.
Anything other than `pass` fails the run, except a `known-limitation` that is
listed in [KNOWN-LIMITATIONS.md](KNOWN-LIMITATIONS.md).

## Last full run

On 14 December 2026, on the four final branches merged together (release
97f88e2, plugin 7c3595f, engine 2b240c2, app 35c0bfe), in GitHub Actions run
[49316706670](https://github.com/sayandey18/shipcove/actions/runs/49316706670):
every job passed.

| Setup | Result |
|---|---|
| SQLite v3.2.1 → MySQL 8.0 | 61 of 61 checks passed |
| SQLite v2.2.23 → MySQL 8.0 | 61 of 61 checks passed |
| SQLite v3.2.1 → MariaDB 10.11 | 61 of 61 checks passed |
| SQLite v3.2.1 → MySQL 8.0, through the desktop app's buttons | 61 of 61 checks passed |

Also in that run: the plugin on PHP 7.4, 8.1 and 8.3 (`php -l`, 156 unit
tests, committed ZIP matches a fresh build), engine and app lint, type checks
and tests on Ubuntu and Windows, and the Windows installer
(`Shipcove-Setup-0.1.0.exe`, 116 MB) built, installed silently, launched with
the engine wired and Windows secret storage working, and uninstalled.
