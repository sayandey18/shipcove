# AGENTS.md

Guide for AI agents (and people) working on Shipcove. Read this file first, then
the `AGENTS.md` inside the package you are changing (`app/`, `engine/`,
`plugin/`, `e2e/`). For anything visual, read [`DESIGN.md`](DESIGN.md).
Step-by-step recipes for common jobs are in [`.claude/skills/`](.claude/skills/).

The project owner does not read code. They review the pull request description
and merge. Every PR must therefore be finished, tested and explained in plain
words. Nobody else will catch what you leave out.

## What Shipcove is

Shipcove publishes a WordPress site from **WordPress Studio** (local, SQLite) to a
**live WordPress site** on any host (Plesk, cPanel or another control panel;
MySQL or MariaDB) in one click, over HTTPS,
with no SSH or FTP. Production is backed up before anything is replaced, and a
publish can be rolled back from History.

| Package | What it is | Language |
|---|---|---|
| `plugin/` | Shipcove Receiver, the WordPress plugin installed on the live site. Signed REST API under `shipcove/v1`. | PHP 7.4+ |
| `engine/` | `@shipcove/engine`: finds Studio sites, exports them, builds and verifies packages, uploads and drives a deploy. Also a CLI. | TypeScript, Node 22.5+ (`node:sqlite`) |
| `app/` | The desktop app for Windows and Linux (Electron 45 + React 19 + Tailwind v4 + Vite). Uses the engine in the main process. | TypeScript |
| `installer/` | Windows NSIS installer and Linux `.deb` + AppImage (electron-builder). Bundle the plugin ZIP. Not signed (Windows signing can be switched on, see `docs/CODE-SIGNING.md`). | Node scripts |
| `e2e/` | Docker end-to-end suite: real Studio-style SQLite source, real Apache/PHP/MySQL target behind TLS. | Node + PHP |
| `docs/` | User and protocol docs, release notes. | Markdown |
| `web/` | The public website: Next.js 16 front end with WordPress as a headless CMS, plus the Shipcove Site WordPress plugin. Separate from the product; see `web/AGENTS.md`. | TypeScript, PHP 8.3 |

`docs/PROTOCOL.md` is the contract between the engine and the plugin. If you
change behaviour on either side of the wire, change PROTOCOL.md in the same PR.

## How a publish works

1. **Detect.** The engine reads Studio's `~/.studio/config.json` (or the
   older `cli.json` / `appdata-v1.json`; the same `~/.studio` on Windows, macOS
  and Linux) to list sites
   (`engine/src/studio/detect.ts`). Users can also add a site folder by hand.
2. **Export the database.** `exportDatabase` tries the Studio CLI
   (`studio export <file> --mode db --path <site>`), then falls back to the
   built-in SQLite → MySQL converter (`engine/src/db/sqlite-to-mysql.ts`). It
   reads the SQLite Database Integration plugin's tables directly, v3
   (information-schema tables) and v2 (`_mysql_data_types_cache`). **Never
   assume a Studio site has MySQL.**
3. **Check the dump.** `engine/src/db/dump.ts` splits and classifies every
   statement and keeps only what the receiver accepts (PROTOCOL.md §4.2).
4. **Build the package.** A ZIP with `manifest.json`, `checksums.sha256`,
   `database.sql` and `wp-content/{themes,plugins,mu-plugins,uploads,languages,fonts}`
   (`engine/src/package/`). File rules are in `engine/src/package/files.ts`: Studio's own
   mu-plugins, the SQLite drop-in, caches, `.git`, `node_modules`, the receiver
   itself and executables in media folders are left out; `.deployignore` is
   honoured; symlinks inside the site are followed, links pointing outside are
   skipped. The engine verifies its own package with the same limits the
   receiver uses before uploading.
5. **Upload.** `POST /deployments`, then 8 MiB chunks (`PUT`, falling back to
   `POST`), 3 in flight, resumable, then `POST …/finalize`
   (`engine/src/deploy/uploader.ts`, `engine/src/http/client.ts`).
6. **Apply.** The engine calls `POST …/apply` until the job is done. Each call
   runs a time slice (default 20 s) on the server, so no request hits PHP or
   proxy time limits. `202` means another request is already working.
7. **Server steps** (`plugin/shipcove-receiver/includes/class-runner.php`):
   `preflight → extract → db_import → db_prepare → db_replace → backup_db → swap → cleanup`.
   The database is imported into temporary tables (`wpt<6>_`), URLs are
   replaced there, production is dumped as the backup, then tables are renamed
   in and the `wp-content` folders are moved (not copied) into the backup. The
   swap is journalled and reversed on failure. Failures after the swap are
   reported as warnings, not as a failed job.
8. **After the swap.** `cleanup` asks for a permalink flush
   (`class-permalinks.php`): the next request flushes rewrite rules once the
   maintenance flag is gone and logs what it did.
9. **Rollback** restores a completed job's backup with the same machinery
   (`preflight → db_import → db_prepare → backup_db → swap → cleanup`), so a
   rollback can itself be rolled back.

### Security and authentication

- Every request is signed with HMAC-SHA256 (headers `X-Shipcove-Key`,
  `X-Shipcove-Timestamp`, `X-Shipcove-Nonce`, `X-Shipcove-Signature`). The string to
  sign is `METHOD\nPATH\nTIMESTAMP\nNONCE\nhex(sha256(body))`, where PATH starts
  at `/shipcove/v1/` (no `/wp-json`, no query). ±300 s clock skew, each nonce once
  per key. A test vector is in PROTOCOL.md §2 and is checked by both the engine
  and plugin unit tests.
- 30 failed signatures per IP in 5 minutes blocks that IP for 15 minutes; 1200
  requests per key per minute.
- HTTPS is required unless `SHIPCOVE_ALLOW_INSECURE` is defined (tests only).
- The connection string (`shipcove1.…`) holds the site URL, key id and secret. The
  app stores secrets with Electron `safeStorage` (DPAPI on Windows, the desktop
  keyring on Linux) and refuses to save one when
  only `basic_text` is available. A secret is never sent back to the renderer.
- Plugin error codes start with `shipcove_`. A 401/403 without one comes from a
  firewall or security plugin, not from Shipcove.

### Storage on the server

`class-storage.php` picks where packages and backups live:
`SHIPCOVE_DATA_DIR`, else `<parent of the WordPress root>/private/shipcove` (root
install) or `private/shipcove-<folder>-<6 hex>` (site in a subfolder, so two
sites on one domain never share backups), as long as it is on the same disk as
`wp-content`. Otherwise `wp-content/shipcove-data-<random>/` protected by
`.htaccess`, `web.config` and `index.php`, with dumps saved as `.sql.php` that
start with `exit`. The 3 newest backups are kept (`SHIPCOVE_KEEP_BACKUPS`).

### Maintenance mode

While a job swaps files, `wp-content/shipcove-maintenance.flag` is present (auto
expires after 30 minutes). A must-use guard (`mu/shipcove-guard.php`, installed as
`wp-content/mu-plugins/shipcove-guard.php`) answers visitors with 503, lets the
Shipcove API and `wp-login.php` through, lets logged-in admins into wp-admin, and
sends logged-out wp-admin visitors to the login page.

## Repository map

```
AGENTS.md  CLAUDE.md  DESIGN.md     ← you are here
README.md  CONTRIBUTING.md  LICENSE ← front page, guide for contributors, GPL-2.0-or-later
brand/                              ← the logo (SVG master) and the script that makes the icons
.claude/skills/                     ← step-by-step recipes for agents
.claude/commands/ .claude/agents/  ← Anthropic's review commands and agents (Apache 2.0)
.github/workflows/ci.yml            ← every push and PR
.github/workflows/security.yml      ← CodeQL, Semgrep, dependency review, Claude security review
.github/workflows/release.yml       ← manual release from main
.github/ISSUE_TEMPLATE/             ← bug report and feature request forms
app/
  src/main/        Electron main process: handlers.ts (IPC), run-manager.ts,
                   targets-store.ts (encrypted secrets), security.ts, engine/
  src/preload/     preload.ts: the only bridge, exposes window.shipcove
  src/renderer/    React UI: App.tsx (shell), screens/, components/ui.tsx,
                   state/ (store.tsx, run.ts), styles.css (design tokens)
  src/shared/      ipc.ts (channels + ShipcoveApi), types.ts, validation.ts
  scripts/         build-main.mjs (esbuild), smoke.mjs (launches the app)
  test/            vitest
engine/
  src/studio/      detect, Studio CLI, DB export, wp-config and site URL
  src/db/          SQLite reader, SQLite→MySQL converter, dump checker
  src/package/     file rules, builder, manifest, zip, verify
  src/http/        signing, client (retries, PUT→POST fallback), connection string
  src/deploy/      uploader, orchestrator (deploy, rollback, history)
  src/store/       JSON profiles and history (used by the CLI)
  src/cli.ts       node dist/cli.js sites|build|deploy|rollback
  test/            vitest (+ real.integration.test.ts, opt-in)
plugin/
  shipcove-receiver/ the plugin: shipcove-receiver.php, includes/class-*.php,
                   mu/shipcove-guard.php, readme.txt
  dist/            committed release ZIP + .sha256 (must match the source)
  scripts/build-zip.sh   deterministic ZIP build
  tests/unit/run.php     plain-PHP unit tests (no WordPress)
  tests/wp/*.php         tests that run inside a real WordPress (via e2e)
  tests/e2e/             manual plugin-only e2e against a local WordPress (not in CI;
                         covers rate limiting, crash and resume, preserved users)
  tools/           make-package.php, shipcove-client.php (test helpers)
installer/         build-win.mjs, build-linux.mjs, lib/stage.mjs (shared steps),
                   electron-builder.yml, scripts/ (plugin ZIP, packaged smoke test)
e2e/               run.mjs, docker-compose.yml, docker/, lib/, php/, scripts/
web/               the website: src/ (Next.js), wordpress/shipcove-site/ (site plugin),
                   docker/ (local WordPress), tests/ (vitest, Playwright, plugin
                   PHP tests); see web/AGENTS.md
docs/              PROTOCOL, SETUP, TESTING, TROUBLESHOOTING, SECURITY,
                   KNOWN-LIMITATIONS, release-notes/, design/
```

## Skills (recipes)

Each folder in `.claude/skills/` has a `SKILL.md` with the exact steps. Any
agent can follow them; Claude Code loads them automatically.

| Skill | Use it to |
|---|---|
| `cut-release` | Prepare a version PR and publish a release through the Release workflow |
| `build-plugin-zip` | Bump the plugin version and rebuild the committed ZIP after any plugin change |
| `add-rest-endpoint` | Add or change a `shipcove/v1` route in PROTOCOL.md, plugin and engine together |
| `safe-db-change` | Change export, import, URL replacement, backup, swap or rollback without risking data |
| `add-ipc-channel` | Give the renderer a new ability through the preload bridge |
| `implement-screen` | Build or change UI to match DESIGN.md and the design reference |
| `run-e2e-locally` | Run the Docker end-to-end suite and read its report |
| `open-pr` | Run the checks, fill in the PR template and watch CI |

`.claude/` also holds Anthropic's official review and design tools, copied
unchanged under the Apache License 2.0 ([notices](.claude/THIRD_PARTY_NOTICES.md)):
the `frontend-design` and `claude-md-improver` skills, the `/code-review`,
`/review-pr`, `/feature-dev` and `/revise-claude-md` commands in
`.claude/commands/`, and review agents in `.claude/agents/` (`code-simplifier`,
`code-reviewer`, `silent-failure-hunter`, `pr-test-analyzer`,
`comment-analyzer`, `type-design-analyzer`, `code-explorer`, `code-architect`).
Other agents can read them as plain instructions. Where they disagree with this
file or `DESIGN.md`, Shipcove's rules win.

## Setup and commands

Needs Node 22 (22.5 or newer), PHP 8.x with Composer for the plugin, and Docker
Compose v2 for the end-to-end suite. All commands below were run on this
repository and pass.

**Engine** (build it first: the app depends on it through `file:../engine`)

```bash
cd engine
npm ci
npm run typecheck
npm test            # vitest, about 100 tests
npm run build       # tsc → dist/ (needed by the app and e2e)
```

The engine has no lint script; CI runs `npm run lint --if-present`.

**App**

```bash
cd app
npm ci
npm run typecheck   # renderer + main/preload tsconfigs
npm run lint        # eslint
npm test            # vitest, about 120 tests
npm run build       # vite (renderer) + esbuild (main, preload)
npm run dev         # live development
# Launch the built app, visit every screen, save screenshots to app/screenshots/
SHIPCOVE_SMOKE_DISABLE_GPU=1 xvfb-run -a npm run smoke   # Linux; plain `npm run smoke` on Windows
```

If `npm run smoke` says Electron failed to install, run
`node node_modules/electron/install.js` in `app/` once.

**Plugin**

```bash
php plugin/tests/unit/run.php        # about 250 plain-PHP unit tests
cd plugin && composer test           # same tests; composer lint = php -l on every file
bash plugin/scripts/build-zip.sh     # rebuild plugin/dist/shipcove-receiver-<version>.zip
git diff --exit-code plugin/dist     # must be empty unless you changed the plugin
```

`composer install` creates `plugin/vendor/` and `plugin/composer.lock`; they are
ignored, never commit them. Running Composer as root needs
`COMPOSER_ALLOW_SUPERUSER=1`.

**End-to-end** (Docker; see `e2e/AGENTS.md` and `.claude/skills/run-e2e-locally/`)

```bash
(cd engine && npm ci && npm run build)
node e2e/run.mjs                     # full suite, engine path
node e2e/run.mjs --env-only --keep   # just start the two sites and leave them up
bash e2e/scripts/with-desktop.sh node e2e/run.mjs --via-app   # drive the real app
```

**Windows installer** (Windows only)

```bash
node installer/build-win.mjs          # → dist-installer/Shipcove-Setup-<version>.exe
```

**Linux packages** (Linux only)

```bash
node installer/build-linux.mjs        # → dist-installer/Shipcove-<version>-amd64.deb and -x86_64.AppImage
# launch a package with a throwaway keyring and a stand-in Studio site in ~/Studio
XDG_CURRENT_DESKTOP=GNOME SHIPCOVE_SMOKE_REQUIRE_STORAGE=1 \
  e2e/scripts/with-desktop.sh node installer/scripts/smoke-packaged.mjs <path to shipcove or the AppImage>
```

## CI

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`
and `shipcove/**` branches:

- **Engine** (Ubuntu + Windows): install, lint (if present), type-check, unit tests, build.
- **App** (Ubuntu + Windows): builds the engine, then install, lint, type-check,
  unit tests, build; on Windows also launches the app and visits every screen
  (screenshots uploaded as `app-screenshots`).
- **Plugin** (PHP 7.4, 8.1, 8.3): syntax check, Composer tests, plain-PHP unit
  tests; on 8.3 it rebuilds the ZIP and fails if `plugin/dist` changes
  ("Committed plugin ZIP matches the source"), then uploads `shipcove-receiver-plugin`.
- **End-to-end**: SQLite v3 → MySQL 8, SQLite v2 → MySQL 8, SQLite v3 →
  MariaDB 10.11 through the engine, plus SQLite v3 → MySQL 8 driven through the
  real desktop app.
- **Windows installer**: builds it, installs silently, launches the packaged
  app, uninstalls, uploads `shipcove-windows-installer`.
- **Linux packages**: builds the `.deb` and AppImage, installs the `.deb` with
  Ubuntu's AppArmor restriction on (so its profile is tested), launches both
  (engine wired, GNOME keyring working, a Studio site in `~/Studio` listed),
  removes the `.deb`, uploads `shipcove-linux-packages`.
- **Website**: lint, type-check, unit tests, plugin syntax and tests, build
  without WordPress, Playwright and accessibility checks in Chromium, Firefox
  and WebKit.
- **Website with WordPress**: starts the Docker WordPress with the approved
  content, builds against it, sends a contact message and checks that an edit
  in WordPress reaches the page.
- **CI passed**: one check that sums up every job above. If you add a CI job,
  add it to that job's `needs`.

`.github/workflows/security.yml` runs on every pull request: CodeQL
(TypeScript, JavaScript, Python, workflows), Semgrep (the plugin's PHP and the
TypeScript), dependency review, and the Claude security review once the
`ANTHROPIC_API_KEY` secret is set. Each fails only on problems the PR adds, and
**Security passed** sums them up ([`docs/SECURITY-CHECKS.md`](docs/SECURITY-CHECKS.md)).
Fix a finding in the same branch; never silence or weaken a check to get green.

A PR is ready only when every check is green.

## Releases

Releases are made by `.github/workflows/release.yml`, started by hand on
`main`. Follow `.claude/skills/cut-release/SKILL.md`. In short:

- The tag is `v` + `app/package.json` version. The engine version stays `0.1.0`.
- The plugin has its own version (`plugin/shipcove-receiver/shipcove-receiver.php`
  header and `SHIPCOVE_RECEIVER_VERSION`, `readme.txt`), and its committed ZIP
  `plugin/dist/shipcove-receiver-<version>.zip` + `.sha256` must exist.
- `docs/release-notes/<tag>.md` must exist; it becomes the release text and
  what the app shows under "What's new" in Settings › Updates.
- The release carries the update files installed copies read (`latest.yml`,
  the installer's `.blockmap`, `latest-linux.yml`). Publishing a release makes
  installed copies offer it, pre-releases included.
- The workflow reuses the artifacts of the successful CI run on the same
  commit, checks the plugin ZIP checksum against the committed `.sha256`,
  writes `SHA256SUMS`, creates the release (a pre-release by default), then
  downloads every asset again and verifies the checksums.
- Never release without the owner asking for it.

## Rules that must not be broken

**Security**
- Every REST route uses `Shipcove_Auth::check` as its permission callback. No
  unauthenticated endpoints, no "debug" routes.
- Never weaken package validation (`class-package-validator.php`): no symlinks,
  no paths outside the package, zip-bomb ratio and size limits, checksums for
  every file, only the allowed SQL statements (PROTOCOL.md §4).
- SQL from a package is never executed as-is: `class-sql-importer.php` accepts
  only `DROP TABLE`, `CREATE TABLE`, and `INSERT`/`REPLACE` with literal values
  into back-quoted, prefixed tables.
- Search-replace never calls `unserialize()`; it rewrites serialized lengths
  itself (`class-search-replace.php`).
- Never turn off TLS certificate checks in the engine or app.
- Never log or display a secret, a connection string, a signature or a
  password. The engine's `Redactor` and the app's `redactSecrets` scrub logs;
  register any new secret with them.
- Renderer code never imports `electron`, `node:*` or main-process code (ESLint
  enforces this). Everything goes through `window.shipcove` (preload).
- Keep the Electron hardening in `app/src/main/security.ts` and the CSP in
  `app/src/renderer/index.html`: context isolation, sandbox, no node integration, no new
  windows or navigation, permissions denied.
- The repository is public. Never commit secrets, real customer data, real
  site addresses, or personal details.

**Data safety on the server**
- Production is backed up before it is replaced, every time.
- New database work goes into temporary tables first and is swapped in by
  rename. Never write to live tables during a deploy.
- Keep the receiver's own tables (`shipcove_jobs`, `_log`, `_nonces`, `_hits`)
  and options (`shipcove_keys`, `shipcove_data_dir`, `shipcove_db_version`) out of
  backups and swaps (`Shipcove_DB::OWN_TABLES`, `OWN_OPTIONS`).
- Every runner step must be resumable: it can be cut off at any point by the
  time slice or a crash and must continue on the next `apply`.

**Plugin structure**
- `shipcove-receiver.php` loads every class up front. Never lazy-load a class:
  the plugins folder is moved during the swap.
- `mu/shipcove-guard.php` has **no plugin header** on purpose. WordPress's
  "Activate" link picked up the guard's header and broke activation (fixed in
  1.0.1). The header is added only when the guard is copied into
  `mu-plugins/` (`Shipcove_Maintenance::guard_contents()`).
- Subfolder installs are real: a site can live at `example.com/projects/site`.
  Paths and storage must work there (covered by e2e).

## Pull requests

- One concern per PR. Branch from `main` as `shipcove/<short-topic>`. Never push
  to `main` directly.
- Fill in `.github/pull_request_template.md`. Write the description for
  someone who does not read code: what a user would notice before and after.
- Code changes need tests in the same PR: engine/app in vitest, plugin in
  `plugin/tests/unit/run.php` or `plugin/tests/wp/`, cross-package behaviour in
  `e2e/`.
- Changing plugin PHP means bumping the plugin version and rebuilding the
  committed ZIP (`.claude/skills/build-plugin-zip/`), or CI fails.
- Update the docs in the same PR when behaviour changes: `docs/PROTOCOL.md`
  for the wire format, `docs/TROUBLESHOOTING.md` for new errors (the app
  links some codes to their heading there, `app/src/shared/troubleshooting.ts`;
  a test fails if a linked heading is renamed),
  `docs/KNOWN-LIMITATIONS.md`, `docs/SETUP.md` for user steps, and the next
  `docs/release-notes/v<version>.md`.
- Every PR is reviewed before it is merged. Do not merge your own PR unless
  the owner has said so.
- Commit messages: a short summary line, a blank line, then why.

## Testing expectations

- Unit-test pure logic where it lives. Handlers in `app/src/main/handlers.ts`
  are plain functions so they can be tested without Electron (`app/test/helpers/fakes.ts`).
- A bug fix comes with a test that failed before the fix.
- Test files are named `*.test.ts` (Playwright: `*.spec.ts`). Code they share
  goes in a `helpers/` folder next to them, under a name that says what it holds
  (`app/test/helpers/fakes.ts`, `engine/test/helpers/site.ts`,
  `web/tests/e2e/helpers/settle.ts`), so the test runner never picks it up.
- Anything that touches deploy, rollback, maintenance, storage, URL
  replacement or permalinks needs an e2e check (`e2e/run.mjs` or a
  `plugin/tests/wp/*.php` file, which e2e runs inside the real target).
- UI changes: keep `app/scripts/smoke.mjs` and `e2e/lib/app-driver.mjs` in
  step. Both find controls by their accessible names and visible text, so
  renaming a button or heading means updating them (see DESIGN.md
  "Names the tests depend on").

## Known limitations

See `docs/KNOWN-LIMITATIONS.md`. The big ones: Windows and Linux only (no
macOS), packages not signed, Linux needs a desktop keyring and the AppImage
won't run on Ubuntu 23.10+ (use the `.deb`), single-site WordPress only (multisite is refused on activation),
a full publish has been tested end to end on Linux only, and real control
panels (Plesk, cPanel) and Studio themselves are not run in tests (the owner
has checked a real Plesk server by hand).

## Gotchas learned the hard way

- **Plugin header in the mu guard.** See above. Do not add a `Plugin Name:`
  comment to `mu/shipcove-guard.php`.
- **Maintenance lockout.** The guard once blocked admins too; admins
  (`manage_options`) must always reach wp-admin during maintenance (1.0.2).
- **Permalinks after publish.** Rewrite rules must be flushed after a swap or
  every page but the home page 404s (1.0.3). The flush is claimed by deleting
  the `shipcove_flush_rewrite` option so it runs once.
- **Subfolder sites.** Storage, URLs and `.htaccess` differ when WordPress is
  not at the document root. Test with the e2e subfolder site.
- **Allow header.** WordPress calls the permission callback again for each
  handler when it builds the `Allow` header. `Shipcove_Auth::check` caches its
  answer per request so a nonce is not burnt twice
  (`plugin/tests/wp/auth-check-twice.php`).
- **E2E selectors.** The app driver once matched the sidebar's "Plesk targets"
  button (now "Target hosts") when looking for "Plesk target". Anchor regexes (`^…$`) and match full
  accessible names.
- **Studio is not MySQL.** Studio sites use SQLite through the SQLite Database
  Integration plugin, in two storage versions. Test both.
- **Linux sandbox.** Ubuntu 23.10+ blocks unprivileged user namespaces, which
  Chromium's sandbox needs. The `.deb` installs an AppArmor profile for
  `/opt/Shipcove/shipcove` (electron-builder's default postinst); the AppImage
  can't, so it is for other distributions. Never ship `--no-sandbox`.
- **Linux keyring in headless runs.** With no desktop session Electron picks
  `basic_text`. Tests run under `e2e/scripts/with-desktop.sh` with
  `XDG_CURRENT_DESKTOP=GNOME` (or `--password-store=gnome-libsecret`).
- **Electron binary in CI-like sandboxes.** If `npm ci` cannot download
  Electron, run `node node_modules/electron/install.js` before the smoke test.
