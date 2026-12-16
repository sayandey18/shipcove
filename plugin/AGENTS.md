# plugin/AGENTS.md

Rules for the WPShip Receiver WordPress plugin. Read the root `AGENTS.md` and
`docs/PROTOCOL.md` first. This code runs on the owner's production site:
treat every change as one that can break a live website.

## Structure

- `wpship-receiver/wpship-receiver.php` defines `WPSHIP_RECEIVER_VERSION`,
  requires **every** class up front, and hooks everything.
- `includes/`:
  `class-plugin.php` (activation, upgrades, cron, multisite refusal),
  `class-auth.php` (HMAC check, nonces, rate limits),
  `class-rest.php` (routes under `wpship/v1`),
  `class-jobs.php`, `class-runner.php` (time-sliced, resumable steps),
  `class-package-validator.php`, `class-sql-reader.php`,
  `class-sql-importer.php`, `class-sql-dumper.php`,
  `class-search-replace.php`, `class-file-ops.php`, `class-db.php`,
  `class-storage.php`, `class-maintenance.php`, `class-permalinks.php`,
  `class-keys.php`, `class-admin.php` (Settings › WPShip page), `class-util.php`.
- `mu/wpship-guard.php`: the maintenance guard source. **No plugin header**
  in this file (see Gotchas in the root AGENTS.md).
- `dist/`: the committed release ZIP and its `.sha256`.
- `tools/`: `make-package.php` and `wpship-client.php`, used by tests.

## Rules

- PHP 7.4 compatible: no `match`, `str_contains`, named arguments, union
  types, `readonly`, enums or other PHP 8 syntax. CI runs PHP 7.4, 8.1 and 8.3.
- WordPress coding style: tabs, spaces inside parentheses, `array()`, Yoda
  conditions where the file already uses them. Classes are `WPShip_*` with
  static methods, one class per `class-*.php` file.
- Every file starts with `if ( ! defined( 'ABSPATH' ) ) { exit; }`.
- New classes are added to the require list in `wpship-receiver.php` and, if
  they are unit-testable, to `tests/unit/run.php`. Never load a class lazily.
- Every route's `permission_callback` is `array( 'WPShip_Auth', 'check' )`.
- Errors are `WP_Error` with a `wpship_` code and an HTTP status, and are
  listed in PROTOCOL.md. Messages are safe to show to the user and never
  contain secrets or full server paths beyond what PROTOCOL.md allows.
- Database: build SQL with `WPShip_DB` helpers (identifier quoting, `$wpdb->prepare`).
  Package SQL only ever goes through `WPShip_SQL_Importer`. Work on
  temporary tables; production tables change only by rename during `swap`.
- Long work belongs in a runner step that saves its position and can be
  resumed. Assume the request can die at any line.
- Never `unserialize()` data from a package.
- Files: use `WPShip_File_Ops` and `WPShip_Storage`. Everything a deploy writes
  lives in the data directory or the staging folder, never in the web root
  without protection.
- User-facing strings in wp-admin use `esc_html__( '…', 'wpship-receiver' )`.
- Do not change the receiver's own tables or options lists without a
  migration in `WPShip_Plugin::maybe_upgrade` and a `wpship_db_version` bump.

## Every PHP change ships a new plugin version

Follow `.claude/skills/build-plugin-zip/SKILL.md`: bump `Version:` and
`WPSHIP_RECEIVER_VERSION`, update `readme.txt` (Stable tag, the ZIP name under
Installation, a Changelog entry) and the ZIP name in `plugin/README.md`,
remove the old ZIP and `.sha256`, rebuild with `bash plugin/scripts/build-zip.sh`,
and commit the new ZIP and `.sha256`. CI fails if the committed ZIP does not
match the source.

## Tests

```bash
php plugin/tests/unit/run.php     # plain PHP, no WordPress needed
cd plugin && composer test && composer lint
```

- Unit tests: add a `group( '…' )` block with `ok()` / `eq()` to
  `tests/unit/run.php`. Use `tmpdir()` for files.
- Tests that need WordPress: add `tests/wp/<name>.php`, using the `wpship_t()`
  pattern from `tests/wp/auth-check-twice.php`. `node e2e/run.mjs` runs every
  file in that folder inside the real target site.
- Behaviour across the wire (deploy, rollback, maintenance, storage) needs an
  e2e check too (`e2e/AGENTS.md`).
