# Testing

## Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and `wpship/**` branches
and on pull requests:

| Job | Runs on | What it does |
|---|---|---|
| Engine | Ubuntu, Windows | `npm ci`, lint, type-check, unit tests, build in `engine/` |
| App | Ubuntu, Windows | Same in `app/` (after building the engine) |
| Plugin | PHP 7.4, 8.1, 8.3 | `php -l` on every file, Composer install and PHP tests, builds `wpship-receiver.zip` (artifact `wpship-receiver-plugin`) |
| End-to-end | Ubuntu, two SQLite plugin versions | The full suite below |
| Windows installer | Windows | Builds the NSIS installer with the engine bundled (artifact `wpship-windows-installer`) and smoke-tests the unpacked app |

Jobs for a component are skipped while that component's folder doesn't exist.

## End-to-end suite

Requirements: Docker with Compose v2, Node 22, Python 3, `git`, `openssl`,
`curl`, `unzip`, and PHP + Composer if the plugin ZIP must be built.

```bash
cd engine && npm ci && npm run build && cd ..
node e2e/run.mjs                 # full run, writes e2e/work/report.json
node e2e/run.mjs --env-only --keep   # just build both sites and leave them running
SQLITE_PLUGIN_VERSION=v2.2.23 node e2e/run.mjs   # older Studio database layout
WPSHIP_PLUGIN_ZIP=/path/to/wpship-receiver.zip node e2e/run.mjs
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
  content and a second user.
- **Target ("Plesk") site**: WordPress on MySQL 8.0 behind nginx with TLS
  (a throwaway CA generated per run; certificate checks stay on), Plesk-like
  PHP limits (`upload_max_filesize 2M`, `post_max_size 8M`), at
  `https://localhost:8443`, seeded with a production-only post.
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
- pages and pretty permalinks load; plugin shortcode renders

Negative cases, using an independent protocol client (`e2e/lib/client.mjs`),
each followed by a check that the target did not change: wrong secret, unknown
key, stale timestamp, replayed nonce, body changed after signing, plain HTTP,
and tampered packages (flipped byte with the original checksum, modified file
with stale checksums, unlisted extra file, `..` path, file outside `wp-content/`).

Then history and rollback: the deploy is listed as completed with a backup;
rolling it back restores posts, options, theme/plugin folders and media, and
the receiver plugin stays active.

Every check is reported as `pass`, `fail` or `untested`. Anything other than
`pass` fails the run. Snapshots of each state are kept in `e2e/work/snapshots/`.
