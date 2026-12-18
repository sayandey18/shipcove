<div align="center">

<img src="brand/wpship-logo.svg" width="96" height="96" alt="WPShip logo">

# WPShip

**Publish a WordPress Studio site to your live WordPress site in one click.**<br>
Over HTTPS, with a backup first and one-click rollback. No SSH, no FTP, any host.

[![CI](https://github.com/sayanmatrix/WPShip/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/sayanmatrix/WPShip/actions/workflows/ci.yml)
[![End-to-end tests](https://img.shields.io/github/check-runs/sayanmatrix/WPShip/main?nameFilter=End-to-end%20%28sqlite-v3-mysql8-app%29&label=end-to-end%20tests)](https://github.com/sayanmatrix/WPShip/actions/workflows/ci.yml)
[![Plugin tests](https://img.shields.io/github/check-runs/sayanmatrix/WPShip/main?nameFilter=Plugin%20%28PHP%208.3%29&label=plugin%20tests)](https://github.com/sayanmatrix/WPShip/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/sayanmatrix/WPShip?include_prereleases&sort=semver&label=latest%20release)](https://github.com/sayanmatrix/WPShip/releases)
[![App version](https://img.shields.io/github/package-json/v/sayanmatrix/WPShip/main?filename=app%2Fpackage.json&label=app)](app/package.json)
[![Downloads](https://img.shields.io/github/downloads/sayanmatrix/WPShip/total)](https://github.com/sayanmatrix/WPShip/releases)
[![Open issues](https://img.shields.io/github/issues/sayanmatrix/WPShip)](https://github.com/sayanmatrix/WPShip/issues)
[![Last commit](https://img.shields.io/github/last-commit/sayanmatrix/WPShip/main)](https://github.com/sayanmatrix/WPShip/commits/main)
[![License: GPL-2.0-or-later](https://img.shields.io/badge/license-GPL--2.0--or--later-blue)](LICENSE)

![Windows 64-bit](https://img.shields.io/badge/desktop-Windows%2064--bit-0078D6)
![Linux 64-bit](https://img.shields.io/badge/desktop-Linux%2064--bit-FCC624?logo=linux&logoColor=black)
![WordPress 6.0+](https://img.shields.io/badge/WordPress-6.0%2B-21759B?logo=wordpress&logoColor=white)
![PHP 7.4+](https://img.shields.io/badge/PHP-7.4%2B-777BB4?logo=php&logoColor=white)
![Node.js 22.5+](https://img.shields.io/badge/Node.js-22.5%2B-5FA04E?logo=nodedotjs&logoColor=white)
![Electron 45](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)

[Download](https://github.com/sayanmatrix/WPShip/releases) ·
[Setup guide](docs/SETUP.md) ·
[Troubleshooting](docs/TROUBLESHOOTING.md) ·
[Report a bug](https://github.com/sayanmatrix/WPShip/issues/new/choose) ·
[Contributing](CONTRIBUTING.md)

</div>

> [!IMPORTANT]
> WPShip is in **test releases** (every release so far is a GitHub
> pre-release). It has published to a real Plesk server, but it has not been
> tried yet on cPanel or other control panels, or with a real WordPress Studio
> install. Try your first publish on a test site, not your live one. Publishing
> **replaces** the live site's content; see [Known limitations](#known-limitations).

## Contents

- [Overview](#overview)
- [Supported hosts and requirements](#supported-hosts-and-requirements)
- [Install and use WPShip](#install-and-use-wpship)
- [Development setup](#development-setup)
- [Building for production](#building-for-production)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Technology stack](#technology-stack)
- [Contributing](#contributing)
- [Bug reports and feature requests](#bug-reports-and-feature-requests)
- [Release process](#release-process)
- [Documentation](#documentation)
- [Known limitations](#known-limitations)
- [License](#license)

## Overview

[WordPress Studio](https://github.com/Automattic/studio) is a good place to
build a WordPress site on your own computer. Getting that site onto a real
server usually means exporting files and a database, uploading them over FTP
or SSH, importing the database and fixing every URL by hand.

WPShip does all of that in one click. It has two parts that talk to each other
over a signed HTTPS API:

| Part | Where it runs | What it does |
|---|---|---|
| **WPShip** (desktop app) | Your Windows or Linux computer | Finds your Studio sites, packages one up, uploads it and drives the publish. |
| **WPShip Receiver** (WordPress plugin) | Your live site | Checks the package, backs up the live site, swaps the new version in, and can roll it back. |

### Key features

- **One-click publish** from WordPress Studio to a live WordPress site, over
  HTTPS only. No SSH, FTP or database tools.
- **Backup before every publish.** The live database and `wp-content` folders
  are backed up before anything is replaced; the 3 newest backups are kept.
- **One-click rollback** from the app's **History** screen. A rollback can
  itself be rolled back.
- **Safe swap.** The database is imported into temporary tables and URLs are
  rewritten there, then tables and folders are switched in within seconds. The
  swap is journalled and reversed if it fails.
- **Correct URLs everywhere,** including JSON-escaped and PHP-serialized data,
  rewritten without ever calling `unserialize()`.
- **Studio's SQLite databases** (both storage versions of the SQLite Database
  Integration plugin) are converted to MySQL/MariaDB by the engine; the Studio
  CLI is used when it is available.
- **Large sites on shared hosting.** Uploads go in resumable chunks of up to 8 MiB, and
  server work runs in short time slices, so no request hits PHP or proxy time
  limits.
- **Keeps the live site's user accounts** by default, so production passwords
  keep working (can be switched off per publish).
- **Signed and checked.** Every request is signed with HMAC-SHA256, every file
  in a package is checked against its checksum, and only plain `CREATE TABLE`
  and `INSERT` statements are accepted from a package.
- **Maintenance page for visitors** during the few seconds of the swap, while
  administrators keep access to wp-admin.
- **Permalinks keep working** after a publish: rewrite rules are rebuilt
  automatically, including for sites in a subfolder of their domain.
- **Secrets stay on your computer,** encrypted with the operating system's own
  secure storage (your Windows account, or your desktop keyring on Linux).
- **Light and dark themes** in the desktop app.

## Supported hosts and requirements

WPShip works with any WordPress host that runs PHP and HTTPS, whatever control
panel it uses: **Plesk**, **cPanel** or another panel. Nothing in WPShip
depends on a particular panel. It has been checked by hand on a real Plesk
server, and the automated tests run against a Plesk-like server in Docker. The
[setup guide](docs/SETUP.md) shows where each setting lives in Plesk and in
cPanel.

| | Supported |
|---|---|
| Desktop app | Windows 64-bit (installer); Linux 64-bit (`.deb` for Debian and Ubuntu, AppImage for other distributions). No macOS package |
| Source site | A WordPress Studio site on the same computer (SQLite) |
| Live site | Single-site WordPress 6.0 or newer (tested up to 7.2), PHP 7.4 or newer (8.1+ recommended), MySQL or MariaDB, HTTPS with a valid certificate |
| Not supported | WordPress multisite, plain HTTP |

## Install and use WPShip

The full, step-by-step guide (with host settings for Plesk and cPanel) is in
**[docs/SETUP.md](docs/SETUP.md)**. In short:

1. **Download** the newest release from the
   [Releases page](https://github.com/sayanmatrix/WPShip/releases). Each release
   has these files:
   - `WPShip-Setup-<version>.exe`: the desktop app for Windows.
   - `WPShip-<version>-amd64.deb`: the desktop app for Debian, Ubuntu and
     their derivatives (releases after v0.4.0).
   - `WPShip-<version>-x86_64.AppImage`: the desktop app for other Linux
     distributions, no install needed (releases after v0.4.0).
   - `wpship-receiver-<plugin version>.zip`: the WordPress plugin.
   - `SHA256SUMS`: checksums that confirm the files arrived intact.
2. **Install the plugin** on your live site: in wp-admin, **Plugins → Add New
   Plugin → Upload Plugin**, choose the ZIP, then **Activate**.
3. **Create an access key** under **Settings → WPShip** and copy the
   connection string (it starts with `wpship1.`).
4. **Install the app.** On Windows, run the `.exe`. The installer is not
   code-signed yet, so Windows SmartScreen shows "Windows protected your PC"
   the first time: click **More info**, then **Run anyway**
   ([why, and how to remove it](docs/CODE-SIGNING.md)). On Debian or Ubuntu,
   run `sudo apt install ./WPShip-<version>-amd64.deb`, then open **WPShip**
   from your applications. On other distributions, make the AppImage
   executable (`chmod +x WPShip-<version>-x86_64.AppImage`) and run it. On
   Linux the app keeps secrets in your desktop keyring (GNOME Keyring or
   KWallet), so one must be installed and unlocked.
5. In the app, open **Target hosts**, click **Add target**, paste the
   connection string and click **Test connection**.
6. On **Publish**, pick your Studio site and target host and click
   **Publish to live site**. To undo a publish, use **Roll back** on
   **History**.

To update, install the new `.exe` or `.deb` over the old one (or replace the
AppImage), and upload the new plugin
ZIP with **Replace current with uploaded**. Your target hosts, keys and backups
are kept. Each release's notes say exactly what changed.

## Development setup

### Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| [Node.js](https://nodejs.org/) | 22.5 or newer (the engine uses `node:sqlite`) | Engine, app, installer, end-to-end suite |
| PHP | 7.4 or newer (8.x recommended) | Receiver plugin tests |
| [Composer](https://getcomposer.org/) | | Optional: `composer test` and `composer lint` for the plugin |
| [Docker](https://docs.docker.com/) with Compose v2 | | End-to-end suite |
| Python 3, `git`, `openssl`, `curl`, `unzip` | | End-to-end suite |
| Windows | | Building the NSIS installer |
| Linux | | Building the `.deb` and AppImage |

### 1. Clone the repository

```bash
git clone https://github.com/sayanmatrix/WPShip.git
cd WPShip
```

### 2. Build the engine

The desktop app depends on the engine through `file:../engine`, so build the
engine first.

```bash
cd engine
npm ci
npm run build       # TypeScript → engine/dist/
cd ..
```

### 3. Install and run the desktop app

```bash
cd app
npm ci
npm run dev         # builds the renderer and main process, then opens the app
```

`npm run dev` builds once and launches Electron; run it again after a change.
`npm start` opens the last build without rebuilding.

If Electron reports that it failed to install (common in sandboxes that block
its download during `npm ci`), run this once in `app/`:

```bash
node node_modules/electron/install.js
```

The app finds Studio sites through Studio's own config
(`~/.studio/config.json`); you can also add a site folder by hand on the
**Studio sites** screen.

### 4. Get a live site to publish to

You need a WordPress site with the receiver plugin and HTTPS. For development
the easiest one is the end-to-end suite's Docker setup, which starts a
Studio-style source site and an HTTPS target with the plugin installed:

```bash
node e2e/run.mjs --env-only --keep   # builds both sites and leaves them running
```

See [`e2e/AGENTS.md`](e2e/AGENTS.md) and [docs/TESTING.md](docs/TESTING.md)
for the addresses and how the suite is put together.

### Using the engine from the command line

The engine also has a CLI, useful for debugging without the app:

```bash
node engine/dist/cli.js sites                    # list Studio sites on this computer
node engine/dist/cli.js inspect <site>           # what WPShip sees in one site
node engine/dist/cli.js build <site> --out site.zip
node engine/dist/cli.js verify site.zip          # check a package the way the server will
```

Commands that talk to a live site (`status`, `deploy`, `history`, `rollback`,
`resume`, `cancel`) read the connection string from the `WPSHIP_CONNECTION`
environment variable, or from standard input with `--connection-stdin`. Run
`node engine/dist/cli.js` with no arguments to see every option.

## Building for production

Releases are built by CI, not on a laptop (see [Release process](#release-process)).
To build the same things yourself:

**Engine and app**

```bash
(cd engine && npm ci && npm run build)   # → engine/dist/
(cd app && npm ci && npm run build)      # vite (renderer) + esbuild (main, preload) → app/dist/
```

**Receiver plugin ZIP**

```bash
bash plugin/scripts/build-zip.sh      # → plugin/dist/wpship-receiver-<version>.zip and .sha256
git diff --exit-code plugin/dist      # empty unless you changed the plugin
```

The ZIP build is deterministic: the same source always gives the same bytes,
and CI fails if the committed ZIP does not match the source. After any change
to the plugin's PHP, bump its version and rebuild the ZIP
([`.claude/skills/build-plugin-zip`](.claude/skills/build-plugin-zip/SKILL.md)).

**Windows installer** (run on Windows)

```bash
node installer/build-win.mjs          # → dist-installer/WPShip-Setup-<version>.exe
```

The script installs and builds the engine and app, builds the plugin ZIP
(bundled inside the installer), and runs electron-builder (NSIS, x64).
Options:

- `--skip-install` reuses the existing `node_modules` in `engine/` and `app/`.
- `--dir` builds only the unpacked app (`dist-installer/win-unpacked/`). This
  also works on Linux and macOS, which is handy for checking packaging.
- `WPSHIP_PLUGIN_ZIP=<path>` bundles a prebuilt plugin ZIP instead of building one.

**Linux packages** (run on Linux)

```bash
node installer/build-linux.mjs        # → dist-installer/WPShip-<version>-amd64.deb
                                      #   and dist-installer/WPShip-<version>-x86_64.AppImage
```

Same steps and options as the Windows script (`--dir` gives
`dist-installer/linux-unpacked/`). To launch a package the way CI does, with a
throwaway keyring and a stand-in Studio site:

```bash
sudo apt install ./dist-installer/WPShip-<version>-amd64.deb
XDG_CURRENT_DESKTOP=GNOME WPSHIP_SMOKE_REQUIRE_STORAGE=1 \
  e2e/scripts/with-desktop.sh node installer/scripts/smoke-packaged.mjs /usr/bin/wpship
```

Code signing is off by default. It turns on when `WPSHIP_SIGN_COMMAND` and
`WPSHIP_SIGN_PUBLISHER` are set. [docs/CODE-SIGNING.md](docs/CODE-SIGNING.md)
explains the options for removing the SmartScreen warning, what they cost,
and how to switch signing on.

## Testing

Run the checks for every package you touch before you open a pull request.

| Package | Command (from the repository root) | What it runs |
|---|---|---|
| Engine | `cd engine && npm run typecheck && npm test` | Type-check and vitest unit tests (92) |
| App | `cd app && npm run typecheck && npm run lint && npm test` | Type-check, ESLint and vitest unit tests (77) |
| App smoke | `cd app && npm run build && npm run smoke` | Launches the built app, visits every screen, saves screenshots to `app/screenshots/` |
| Plugin | `php plugin/tests/unit/run.php` | Plain-PHP unit tests, no WordPress needed (229) |
| Plugin (Composer) | `cd plugin && composer test && composer lint` | The same unit tests, and `php -l` on every file |
| End-to-end | `node e2e/run.mjs` | Full publish, rollback and security checks against real Docker sites |

The counts are from `main` at the time of writing. On Linux, run the smoke test
under a virtual display:

```bash
cd app && WPSHIP_SMOKE_DISABLE_GPU=1 xvfb-run -a npm run smoke
```

The engine also has opt-in integration tests: `cd engine && npm run test:integration`.

### End-to-end suite

The suite builds a Studio-style source site (WordPress on SQLite) and a
Plesk-like live site (nginx with TLS in front of Apache and PHP, MySQL 8.0)
in Docker. It publishes, checks the result through WordPress, the database,
the files on disk and HTTPS, tries tampered packages and bad signatures, then
rolls back. Build the engine first.

```bash
(cd engine && npm ci && npm run build)
node e2e/run.mjs                                   # full run, report in e2e/work/report.json
SQLITE_PLUGIN_VERSION=v2.2.23 node e2e/run.mjs     # older Studio database layout
E2E_DB_IMAGE=mariadb:10.11 node e2e/run.mjs        # MariaDB as the live database
bash e2e/scripts/with-desktop.sh node e2e/run.mjs --via-app   # press the real app's buttons (build app/ first)
```

Every check is reported as `pass`, `fail`, `untested` or `known-limitation`.
[docs/TESTING.md](docs/TESTING.md) lists everything the suite sets up and checks.

### Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull
request and on pushes to `main` and `wpship/**` branches:

| Job | Runs on |
|---|---|
| Engine: install, type-check, unit tests, build | Ubuntu, Windows |
| App: install, lint, type-check, unit tests, build; on Windows also the smoke test | Ubuntu, Windows |
| Plugin: syntax check, unit tests, committed ZIP matches the source | PHP 7.4, 8.1, 8.3 |
| End-to-end: SQLite v3 → MySQL 8, SQLite v2 → MySQL 8, SQLite v3 → MariaDB 10.11, and SQLite v3 → MySQL 8 through the desktop app | Ubuntu |
| Windows installer: build, silent install, launch, uninstall | Windows |
| Linux packages: build the `.deb` and AppImage, install the `.deb`, launch both (engine, keyring, a Studio site in `~/Studio`), remove the `.deb` | Ubuntu |

A pull request is ready to merge only when every check is green.

## Project structure

```
WPShip/
├── app/                  Desktop app for Windows and Linux (Electron + React + Tailwind + Vite)
│   ├── src/main/         Electron main process: IPC handlers, publish runs, encrypted target store
│   ├── src/preload/      The only bridge to the window (exposes window.wpship)
│   ├── src/renderer/     React UI: screens/, components/, state/, styles.css (design tokens)
│   ├── src/shared/       IPC channel names, types and validation shared by both sides
│   ├── scripts/          build-main.mjs (esbuild) and smoke.mjs (launches the app)
│   └── test/             vitest unit tests
├── engine/               @wpship/engine: Studio detection, export, packaging, upload, deploy (+ CLI)
│   ├── src/studio/       Finds Studio sites, runs the Studio CLI, reads wp-config
│   ├── src/db/           SQLite reader, SQLite → MySQL converter, dump checker
│   ├── src/package/      File rules, ZIP builder, manifest, package verifier
│   ├── src/http/         Request signing, HTTP client, connection strings
│   ├── src/deploy/       Chunked uploader, deploy / rollback / history
│   ├── src/cli.ts        The wpship-engine command line
│   └── test/             vitest unit tests (+ opt-in integration tests)
├── plugin/               WPShip Receiver WordPress plugin
│   ├── wpship-receiver/  The plugin itself: REST API, runner steps, storage, admin page
│   │   └── mu/           Maintenance guard source, installed into wp-content/mu-plugins
│   ├── dist/             Committed release ZIP + .sha256 (must match the source)
│   ├── scripts/          build-zip.sh (deterministic ZIP build)
│   ├── tests/            Plain-PHP unit tests and tests that run inside WordPress
│   └── tools/            Test helpers (package maker, protocol client)
├── installer/            Windows installer and Linux packages (electron-builder) and their scripts
├── e2e/                  Docker end-to-end suite (Studio-style source, HTTPS target)
├── brand/                Logo master (SVG) and the script that makes every icon
├── docs/                 User guides, protocol, security, release notes, design reference
├── .github/              CI and release workflows, pull request and issue templates
├── .claude/skills/       Step-by-step recipes for common jobs (for people and AI agents)
├── AGENTS.md             Architecture, commands and rules for contributors and agents
└── DESIGN.md             Visual design rules for the app and plugin
```

Each package (`app/`, `engine/`, `plugin/`, `e2e/`) has its own `AGENTS.md`
with the rules for that folder. [AGENTS.md](AGENTS.md) explains step by step
how a publish works, from Studio detection to the server's swap.

## Technology stack

| Area | Technology |
|---|---|
| Desktop app | Electron 45, React 19, Tailwind CSS v4, Vite, Lucide icons, TypeScript (strict) |
| Engine | TypeScript on Node.js 22.5+ (`node:sqlite`), `yazl` / `yauzl` for ZIPs, `ignore` for `.deployignore` |
| Receiver plugin | PHP 7.4+ WordPress plugin, REST API under `wpship/v1` |
| Protocol | HTTPS with HMAC-SHA256 signed requests ([docs/PROTOCOL.md](docs/PROTOCOL.md)) |
| Installer | electron-builder (NSIS for Windows x64; `.deb` and AppImage for Linux x64) |
| Tests | vitest, a plain-PHP test runner, a Docker Compose end-to-end suite, ESLint |
| CI and releases | GitHub Actions |

## Contributing

Contributions are welcome: bug fixes, tests, documentation, and reports from
hosts and control panels we haven't tested yet. Please read
**[CONTRIBUTING.md](CONTRIBUTING.md)** before you start. In short:

1. **Fork** the repository and clone your fork.
2. **Create a branch** from an up-to-date `main`, named `wpship/<short-topic>`:
   ```bash
   git checkout -b wpship/fix-upload-retry
   ```
3. **Make one change per pull request,** with tests in the same PR. Follow the
   rules in [AGENTS.md](AGENTS.md) and the package's own `AGENTS.md`; for
   anything visual, follow [DESIGN.md](DESIGN.md).
4. **Run the checks** for every package you touched (see [Testing](#testing)).
5. **Commit** with a short summary line, a blank line, then why.
6. **Open a pull request** against `main` and fill in the
   [pull request template](.github/pull_request_template.md): what a user saw
   before, what they see now, and how you checked it.
7. **Wait for CI and review.** Every pull request is reviewed before it is merged.

Coding conventions in brief:

- TypeScript is strict (`noUncheckedIndexedAccess`, no `any`), and the app passes ESLint.
- The renderer never imports `electron` or Node modules; everything goes through `window.wpship`.
- Plugin PHP stays PHP 7.4 compatible and follows the WordPress coding style.
- Changing plugin PHP means bumping the plugin version and rebuilding the committed ZIP.
- Changing the wire format means updating [docs/PROTOCOL.md](docs/PROTOCOL.md) in the same PR.
- Never commit secrets, connection strings, real site addresses or personal data: the repository is public.

## Bug reports and feature requests

Found a bug, or have an idea? Please use
**[GitHub Issues](https://github.com/sayanmatrix/WPShip/issues)**.

- **[Report a bug](https://github.com/sayanmatrix/WPShip/issues/new?template=bug_report.yml)**:
  include the app and plugin versions, your control panel, what you did, what
  you expected and what happened, and any error code (codes that start with
  `wpship_` come from the plugin). Check
  [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) first, since many errors
  have a known fix.
- **[Request a feature](https://github.com/sayanmatrix/WPShip/issues/new?template=feature_request.yml)**:
  describe the problem you want solved, not only the solution.
- **Tried WPShip on cPanel or another control panel?** That is very useful
  either way; please open an issue and say how it went.

Never paste a connection string, access key, password or your live site's
private details into an issue: issues are public.

**Security problems:** please don't describe a vulnerability in a public
issue. Open an issue that only says you have a security report, and the
maintainer will arrange a private way to share the details. How WPShip
protects a publish is described in [docs/SECURITY.md](docs/SECURITY.md).

### Working on open issues

- **Search first.** Before opening a new issue, search
  [all issues, open and closed](https://github.com/sayanmatrix/WPShip/issues?q=is%3Aissue),
  and add your details to an existing report instead of opening a duplicate.
- **Find something to work on.** Browse the
  [open issues](https://github.com/sayanmatrix/WPShip/issues), or start with
  ones labelled
  [`good first issue`](https://github.com/sayanmatrix/WPShip/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)
  or [`help wanted`](https://github.com/sayanmatrix/WPShip/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22).
- **Say you're on it.** Leave a comment on the issue before you start, so two
  people don't fix the same thing, and link the issue from your pull request
  (for example `Fixes #12`).

## Release process

Releases are published by the
[Release workflow](.github/workflows/release.yml), started by hand on `main`
by the maintainer. It does not build anything itself: it takes the Windows
installer, the Linux `.deb` and AppImage, and the plugin ZIP from the green CI
run on the same commit, checks the
plugin ZIP against its committed checksum, writes `SHA256SUMS`, creates the tag
and publishes the release (a pre-release by default), then downloads every file
again to verify it.

- The tag is `v` + the app version in `app/package.json` (for example `v0.3.0`).
- The plugin has its own version (currently 1.0.6), set in the plugin header,
  `WPSHIP_RECEIVER_VERSION` and `readme.txt`.
- The release text comes from `docs/release-notes/<tag>.md`, which must exist.
- Every release so far is a pre-release while WPShip is being tested.

The full checklist is in
[`.claude/skills/cut-release/SKILL.md`](.claude/skills/cut-release/SKILL.md).
Past release notes are in [docs/release-notes/](docs/release-notes/).

To check a download, put it next to `SHA256SUMS` and run
`sha256sum -c SHA256SUMS --ignore-missing`. In Windows PowerShell, run
`Get-FileHash <file>` and compare the hash with the one in `SHA256SUMS`.

## Documentation

| Document | What's in it |
|---|---|
| [docs/SETUP.md](docs/SETUP.md) | Step-by-step setup for users: host settings (Plesk and cPanel), plugin, app, first publish, rollback |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Errors and what to do about them |
| [docs/KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md) | What is and isn't tested, and product limits |
| [docs/SECURITY.md](docs/SECURITY.md) | How a publish is protected, and what you are trusting |
| [docs/CODE-SIGNING.md](docs/CODE-SIGNING.md) | The SmartScreen warning, signing options and costs, and how to switch signing on |
| [docs/PROTOCOL.md](docs/PROTOCOL.md) | The wire protocol between the engine and the plugin |
| [docs/TESTING.md](docs/TESTING.md) | CI jobs and the end-to-end suite in detail |
| [docs/release-notes/](docs/release-notes/) | Notes for every release |
| [docs/design/](docs/design/) | Screenshots of the current app and plugin design |
| [AGENTS.md](AGENTS.md) | Architecture, commands and rules for contributors (and AI agents) |
| [DESIGN.md](DESIGN.md) | Visual design rules |
| [brand/README.md](brand/README.md) | The logo files and how the icons are made |
| [plugin/README.md](plugin/README.md), [app/README.md](app/README.md) | Notes on the plugin and the desktop app |

## Known limitations

The main ones today (full list in [docs/KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md)):

- **Publishing replaces the live site's content.** Anything added on the live
  site since the last publish (orders, comments, form entries, new users) is
  overwritten. There is no merge or selective sync.
- **Windows and Linux (64-bit) only** for the desktop app, no macOS. The Windows
  installer and the Linux packages are not signed yet.
- **Single-site WordPress only;** multisite is refused.
- WordPress core and `wp-config.php` on the live site are not updated.
- Only `wp-content/{themes,plugins,mu-plugins,uploads,languages,fonts}` are published.
- Backups live on the same server as the site; keep your host's own backups too.
- The app must stay open during a publish.
- No automatic updates; install new versions over the old one.

## License

WPShip is free software, released under the
**[GNU General Public License, version 2 or (at your option) any later version](LICENSE)**
(GPL-2.0-or-later). This covers the whole repository: the desktop app, the
engine, the WPShip Receiver plugin, the installer scripts and the tests.
By contributing, you agree that your contributions are released under the
same license.

The WPShip logo is original artwork made for WPShip; it is not the WordPress
logo. WordPress is a trademark of the WordPress Foundation.
