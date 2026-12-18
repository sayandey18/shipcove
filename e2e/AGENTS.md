# e2e/AGENTS.md

The end-to-end suite publishes a real Studio-style site to a real WordPress
over TLS and checks the result. Read `.claude/skills/run-e2e-locally/SKILL.md`
for how to run it.

## How it is put together

- `docker-compose.yml` + `docker/`: nginx (TLS on `https://localhost:8443`) in
  front of Apache with PHP 8.2 for the target, MySQL 8 or MariaDB 10.11
  (`E2E_DB_IMAGE`), and a source WordPress on SQLite (`http://localhost:8881`).
- `run.mjs` drives everything: builds the plugin ZIP (or uses
  `SHIPCOVE_PLUGIN_ZIP`), fetches the SQLite Database Integration plugin
  (`SQLITE_PLUGIN_VERSION`, default `v3.2.1`; CI also runs `v2.2.23`), makes
  certificates, starts containers, installs both sites, uploads the receiver
  through WordPress's own uploader, then publishes, checks, rolls back and
  checks again.
- `lib/checks.mjs` records each check as `pass`, `fail`, `untested` or
  `known-limitation`. `--report <file>` writes them as JSON.
- `lib/engine-adapter.mjs` and `engine-worker.mjs` use the built engine;
  `lib/app-driver.mjs` drives the real desktop app (`--via-app`).
- `lib/maintenance-check.mjs`, `lib/subfolder-check.mjs`, `lib/tamper.mjs`
  cover maintenance mode, a site in `/projects/triztek`, and tampered packages.
- `php/` holds helper scripts run inside the containers;
  `php/run-plugin-test.php` runs each `plugin/tests/wp/*.php` inside the target.
- The target uses Plain permalinks and a custom-only `.htaccess` on purpose.

## Rules

- New behaviour on the server gets a check here, named in plain words.
- A check that cannot run is recorded as `untested` with the reason, which
  fails the suite. Never skip a check silently. Use `known-limitation` only for
  something listed in `docs/KNOWN-LIMITATIONS.md`.
- The app driver finds controls by accessible name. Match full names and anchor
  regexes (`^…$`). Keep it in step with `app/scripts/smoke.mjs` and DESIGN.md.
- Use only fake data. Nothing here may point at a real site.
- Generated files go in `e2e/work/` and `e2e/.cache/`, which are ignored.
