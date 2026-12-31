<div align="center">

<img src="brand/shipcove-logo.svg" width="96" height="96" alt="Shipcove logo">

# Shipcove

**Publish a WordPress Studio site to your live WordPress site in one click.**<br>
Over HTTPS, with a backup first and one-click rollback. No SSH or FTP; for PHP 7.4+ and HTTPS hosts.

[![CI](https://github.com/sayandey18/shipcove/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/sayandey18/shipcove/actions/workflows/ci.yml)
[![End-to-end tests](https://img.shields.io/github/check-runs/sayandey18/shipcove/main?nameFilter=End-to-end%20%28sqlite-v3-mysql8-app%29&label=end-to-end%20tests)](https://github.com/sayandey18/shipcove/actions/workflows/ci.yml)
[![Plugin tests](https://img.shields.io/github/check-runs/sayandey18/shipcove/main?nameFilter=Plugin%20%28PHP%208.3%29&label=plugin%20tests)](https://github.com/sayandey18/shipcove/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/sayandey18/shipcove?include_prereleases&sort=semver&label=latest%20release)](https://github.com/sayandey18/shipcove/releases)
[![App version](https://img.shields.io/github/package-json/v/sayandey18/shipcove/main?filename=app%2Fpackage.json&label=app)](app/package.json)
[![Downloads](https://img.shields.io/github/downloads/sayandey18/shipcove/total)](https://github.com/sayandey18/shipcove/releases)
[![Open issues](https://img.shields.io/github/issues/sayandey18/shipcove)](https://github.com/sayandey18/shipcove/issues)
[![Last commit](https://img.shields.io/github/last-commit/sayandey18/shipcove/main)](https://github.com/sayandey18/shipcove/commits/main)
[![License: GPL-2.0-or-later](https://img.shields.io/badge/license-GPL--2.0--or--later-blue)](LICENSE)

![Windows 64-bit](https://img.shields.io/badge/desktop-Windows%2064--bit-0078D6)
![Linux 64-bit](https://img.shields.io/badge/desktop-Linux%2064--bit-FCC624?logo=linux&logoColor=black)
![WordPress 6.0+](https://img.shields.io/badge/WordPress-6.0%2B-21759B?logo=wordpress&logoColor=white)
![PHP 7.4+](https://img.shields.io/badge/PHP-7.4%2B-777BB4?logo=php&logoColor=white)
![Node.js 24](https://img.shields.io/badge/Node.js-24-5FA04E?logo=nodedotjs&logoColor=white)
![Electron 45](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)

[Website](https://shipcove.me) ·
[Download](https://github.com/sayandey18/shipcove/releases) ·
[Setup guide](docs/SETUP.md) ·
[Troubleshooting](docs/TROUBLESHOOTING.md) ·
[Report a bug](https://github.com/sayandey18/shipcove/issues/new/choose) ·
[Contributing](CONTRIBUTING.md)

</div>

> [!IMPORTANT]
> Shipcove is in **test releases** (every release so far, including
> `v0.9.1`, is a GitHub pre-release). Core publishing was tried by hand on
> Plesk, cPanel and Rocket.net before the newer features were added. Pull from
> live was tried by hand on Windows with a development build. Files-only/database-only,
> changed-files-only and Don't publish have only automated tests. Still, try
> your first publish on a test site, not your live one. Publishing **replaces**
> the live site's content (with options to keep live users, comments,
> WooCommerce HPOS orders or supported form entries); see
> [Known limitations](#known-limitations).

## Contents

- [Overview](#overview)
- [Supported hosts and requirements](#supported-hosts-and-requirements)
- [Install and use Shipcove](#install-and-use-shipcove)
- [Settings and automatic updates](#settings-and-automatic-updates)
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
- [Trademarks](#trademarks)

## Overview

[WordPress Studio](https://github.com/Automattic/studio) is a good place to
build a WordPress site on your own computer. Getting that site onto a real
server usually means exporting files and a database, uploading them over FTP
or SSH, importing the database and fixing every URL by hand.

Shipcove does all of that in one click. It has two parts that talk to each other
over a signed HTTPS API:

| Part | Where it runs | What it does |
|---|---|---|
| **Shipcove** (desktop app) | Your Windows or Linux computer | Finds your Studio sites, packages one up, uploads it and drives the publish. |
| **Shipcove Receiver** (WordPress plugin) | Your live site | Checks the package, backs up the live site, swaps the new version in, and can roll it back. |

### Screenshots

<!-- TODO: Replace or add a 20-second demo GIF here once recorded (e.g., docs/design/demo.gif) -->

| Publish from Studio | History and one-click rollback | Receiver plugin in WordPress |
|---|---|---|
| ![Publish screen](docs/design/studio-frame/app-1-publish-ready-light.png) | ![History screen](docs/design/studio-frame/app-4-history.png) | ![Plugin status](docs/design/studio-frame/plugin-1-status.png) |

More screenshots (including dark theme and Pull from live) are in [docs/design/studio-frame/](docs/design/studio-frame/README.md).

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
- **A running publish is protected.** The computer is kept from going to sleep
  while a publish or rollback runs, and quitting Shipcove during one asks first.
- **See what goes before it goes.** The confirm dialog lists how many files
  and database tables a publish sends, their size, and what is left out and
  why (a `.deployignore` rule, a development folder, a link outside the site).
- **Publish only part of the site** when you want: **Files only** (themes,
  plugins, uploads; the live database stays exactly as it is, needs Shipcove
  Receiver 1.3.0) or **Database only** (the live files stay as they are).
- **Faster repeat publishes.** After the first publish from a computer, only
  the files that changed are uploaded; the live site copies the rest from
  itself and checks each one first. If a file was edited on the live site in
  between, Shipcove sends everything instead (needs Shipcove Receiver 1.3.0;
  can be turned off in Settings).
- **Pull the live site into Studio.** **Pull from live…** on the Studio sites
  screen replaces a Studio site with a copy of the live site (database moved to
  the Studio address, themes, plugins and optionally uploads). The Studio site
  from before is kept and **Undo** puts it back. Nothing on the live site
  changes (needs Shipcove Receiver 1.3.0).
- **Leave files out** with a per-site **Don't publish** list (old backups,
  design files, a whole folder the live site should keep as it is).
- **Keeps the live site's user accounts** by default, so production passwords
  keep working (can be switched off per publish).
- **Keeps chosen live data** when you ask: comments, WooCommerce orders or form
  entries made on the live site can stay as they are while everything else is
  replaced (needs Shipcove Receiver 1.2.0).
- **Signed and checked.** Every request is signed with HMAC-SHA256, every file
  in a package is checked against its checksum, and only plain `DROP TABLE`,
  `CREATE TABLE`, `INSERT` and `REPLACE` statements are accepted from a package.
- **Maintenance page for visitors** during the few seconds of the swap, while
  administrators keep access to wp-admin.
- **Permalinks keep working** after a publish: rewrite rules are rebuilt
  automatically, including for sites in a subfolder of their domain.
- **Secrets stay on your computer,** encrypted with the operating system's own
  secure storage (your Windows account, or your desktop keyring on Linux).
- **Light and dark themes** in the desktop app.

## Supported hosts and requirements

Shipcove works with any WordPress host that runs PHP and HTTPS, whatever control
panel it uses: **Plesk**, **cPanel** or another panel. Nothing in Shipcove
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

## Install and use Shipcove

The full, step-by-step guide (with host settings for Plesk and cPanel) is in
**[docs/SETUP.md](docs/SETUP.md)**. In short:

1. **Download** the newest release from the
   [Releases page](https://github.com/sayandey18/shipcove/releases). Each release
   has these files:
   - `Shipcove-Setup-<version>.exe`: the desktop app for Windows.
   - `Shipcove-<version>-amd64.deb`: the desktop app for Debian, Ubuntu and
     their derivatives.
   - `Shipcove-<version>-x86_64.AppImage`: the desktop app for other Linux
     distributions, no install needed.
   - `shipcove-receiver-<plugin version>.zip`: the WordPress plugin.
   - `SHA256SUMS`: checksums that confirm the files arrived intact.
   - `latest.yml`, `Shipcove-Setup-<version>.exe.blockmap` and
     `latest-linux.yml`: update files that installed copies of Shipcove read
     to update themselves. You don't need to download them.
2. **Install the plugin** on your live site: in wp-admin, **Plugins → Add New
   Plugin → Upload Plugin**, choose the ZIP, then **Activate**.
3. **Create an access key** under **Settings → Shipcove** and copy the
   connection string (it starts with `shipcove1.`).
4. **Install the app.** On Windows, run the `.exe`. The installer is not
   code-signed yet, so Windows SmartScreen shows "Windows protected your PC"
   the first time: click **More info**, then **Run anyway**
   ([why, and how to remove it](docs/CODE-SIGNING.md)). On Debian or Ubuntu,
   run `sudo apt install ./Shipcove-<version>-amd64.deb`, then open **Shipcove**
   from your applications. On other distributions, make the AppImage
   executable (`chmod +x Shipcove-<version>-x86_64.AppImage`) and run it. On
   Linux the app keeps secrets in your desktop keyring (GNOME Keyring or
   KWallet), so one must be installed and unlocked.
5. In the app, open **Target hosts**, click **Add target**, paste the
   connection string and click **Test connection**.
6. On **Publish**, pick your Studio site and target host and click
   **Publish to live site**. To undo a publish, use **Roll back** on
   **History**.

To update the app, open **Settings → Updates** and click **Check for updates**
(Shipcove also checks by itself when it starts). Versions older than the first
release with automatic updates must be updated by hand once: install the new
`.exe` or `.deb` over the old one, or replace the AppImage. Update the plugin by
uploading the new ZIP with **Replace current with uploaded**. Your target
hosts, keys and backups are kept. Each release's notes say exactly what changed.

## Settings and automatic updates

**Settings** (at the bottom of the sidebar) has three tabs:

- **General**: the theme (System, Light or Dark), launch Shipcove when you
  sign in, minimize to the system tray (closing the window keeps Shipcove and
  any publish running; with it off, closing the window during a publish asks
  first), a desktop notification when a publish or rollback ends while
  Shipcove isn't the window in front (on by default), remember the last
  Studio site and target host, and ask
  before removing a target host or a site folder. Publishing and rolling back
  always ask first, whatever this setting says.
- **Updates**: the installed version, **Check for updates**, automatic checks
  on or off, test releases on or off, and the update itself: release notes,
  **Download update** or **Later**, download progress, then **Restart to
  install**.
- **About**: the version, the engine and Electron versions, links to this
  repository, the documentation and the issue tracker, and the license.

Settings are saved in `settings.json` in Shipcove's data folder (Windows
`%APPDATA%\Shipcove`, Linux `~/.config/Shipcove`), next to the saved target
hosts. They hold no secrets.

### How updates work

Shipcove uses [electron-updater](https://www.electron.build/auto-update) with
[GitHub Releases](https://github.com/sayandey18/shipcove/releases) as the source.

- Installed copies look for a newer release when Shipcove starts and every 6
  hours (if **Check for updates automatically** is on), or when you click
  **Check for updates**. A check downloads only the small `latest.yml` or
  `latest-linux.yml` file.
- Nothing is downloaded until you click **Download update**. The download is
  checked against the SHA-512 checksum in that file before anything installs.
- **Restart to install** is held back while a publish or rollback runs, so an
  update never interrupts one. On Windows and the AppImage, an update you put
  off with **Later** installs when you next quit Shipcove.
- While **Include test releases** is on (the default), GitHub pre-releases
  count. Every Shipcove release so far is a pre-release, so turning it off
  means no updates until the first full release.
- The repository is public, so the app uses no GitHub token. Nothing about
  GitHub credentials is built into the app or reaches its window.

### Supported platforms

| How Shipcove was installed | Updates | How the update installs |
|---|---|---|
| Windows installer (`Shipcove-Setup-<version>.exe`) | Yes | The new installer runs quietly when Shipcove restarts, then Shipcove opens again |
| Debian or Ubuntu package (`.deb`) | Yes | Your system asks for your password (through `pkexec`), installs the new `.deb` with `dpkg`, then Shipcove opens again. A `.deb` update never installs by itself on quit |
| AppImage | Yes | The AppImage file is replaced with the new one when Shipcove restarts. The folder it is in must be writable |
| Any other copy (a development build, an AppImage that was unpacked, a package type other than `.deb`) | No | **Settings → Updates** says so and links to the download page |

macOS is not a Shipcove platform. The `.deb` is not in an apt repository, so
`apt upgrade` does not update it: the in-app update does.

### Update configuration

- The update source is the `publish` block in
  [`installer/electron-builder.yml`](installer/electron-builder.yml) (GitHub,
  `sayandey18/shipcove`). electron-builder writes it into each package as
  `resources/app-update.yml`. To publish from a fork, change `owner` and `repo`
  there.
- The build writes the update files next to the packages:
  `dist-installer/latest.yml` and `Shipcove-Setup-<version>.exe.blockmap` on
  Windows, `dist-installer/latest-linux.yml` (listing the `.deb` and the
  AppImage) on Linux. CI keeps them with the packages, and the Release
  workflow uploads them and checks that they name the release's version and
  match the packages (`installer/scripts/check-update-files.mjs`).
- The app code is in `app/src/main/updater.ts` (checking, downloading,
  installing), `app/src/main/updater-backend.ts` (electron-updater itself) and
  `app/src/main/update-support.ts` (how this copy was installed). The page
  only sees the state; it never gets a download address or any credential.
- The update files are not signed in this version of electron-builder (26).
  Their integrity rests on HTTPS to GitHub and on who can publish releases in
  this repository, so keep release permissions tight.

### Testing updates

- `cd app && npm test` covers settings storage, the update states (found, up
  to date, no release, network errors, download progress, cancel, checksum
  failure, install blocked during a publish, failed install), how each kind of
  install is detected, and the sign-in start entry on Windows and Linux.
- `npm run smoke` opens **Settings** in the development build, turns a setting
  off and on, switches the theme, and checks that the development build says it
  can't install updates.
- In CI, the Windows installer, the `.deb` and the AppImage are each launched
  by `installer/scripts/smoke-packaged.mjs`, which checks that the packaged app
  knows how it was installed and runs a real check against GitHub Releases.
- An end-to-end update can only be tried once two releases with update files
  exist. To try it: install the older release, publish the newer one, then in
  the older copy open **Settings → Updates**, click **Check for updates**,
  **Download update** and **Restart to install**, and check that **About**
  shows the new version. Do this on Windows, with the `.deb` on Ubuntu, and
  with the AppImage. Starting a publish first and checking that **Restart to
  install** waits for it covers the "never interrupt a publish" rule.

### Moving from WPShip (0.5.0 and older)

Shipcove was called **WPShip** up to app 0.5.0 and plugin 1.0.6. The new
names mean Windows, Linux and WordPress see Shipcove as a new program, so it
does not update WPShip in place:

1. **Uninstall WPShip first.** On Windows, remove **WPShip** under
   **Settings → Apps**, then install `Shipcove-Setup-<version>.exe`. On Debian
   or Ubuntu, the Shipcove `.deb` replaces the `wpship` package by itself.
   Uninstalling keeps WPShip's saved data, and Shipcove copies your target
   hosts and settings from it the first time it starts. On Linux you may need
   to paste each target's secret again (the app says so when it needs it).
2. **Install Shipcove Receiver** on each live site, next to WPShip Receiver
   (upload `shipcove-receiver-<version>.zip` and activate it). It deactivates
   WPShip Receiver and copies its access keys, publish history and backups, so
   your connection strings and rollbacks keep working. WPShip Receiver's own
   data is left as it was; delete that plugin once you no longer need it.

Until you have done both, nothing breaks: Shipcove Receiver still answers the
old WPShip app, and the Shipcove app still accepts `wpship1.` connection
strings. Details are in [docs/SETUP.md](docs/SETUP.md#moving-from-wpship).

## Development setup

### Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| [Node.js](https://nodejs.org/) | 24.x (the engine uses `node:sqlite`) | Engine, app, installer, end-to-end suite |
| PHP | 7.4 or newer (8.x recommended) | Receiver plugin tests |
| [Composer](https://getcomposer.org/) | | Optional: `composer test` and `composer lint` for the plugin |
| [Docker](https://docs.docker.com/) with Compose v2 | | End-to-end suite |
| Python 3, `git`, `openssl`, `curl`, `unzip` | | End-to-end suite |
| Windows | | Building the NSIS installer |
| Linux | | Building the `.deb` and AppImage |

### 1. Clone the repository

```bash
git clone https://github.com/sayandey18/shipcove.git
cd Shipcove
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
node engine/dist/cli.js inspect <site>           # what Shipcove sees in one site
node engine/dist/cli.js build <site> --out site.zip
node engine/dist/cli.js verify site.zip          # check a package the way the server will
```

Commands that talk to a live site (`status`, `deploy`, `history`, `rollback`,
`resume`, `cancel`) read the connection string from the `SHIPCOVE_CONNECTION`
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
bash plugin/scripts/build-zip.sh      # → plugin/dist/shipcove-receiver-<version>.zip and .sha256
git diff --exit-code plugin/dist      # empty unless you changed the plugin
```

The ZIP build is deterministic: the same source always gives the same bytes,
and CI fails if the committed ZIP does not match the source. After any change
to the plugin's PHP, bump its version and rebuild the ZIP
([`.claude/skills/build-plugin-zip`](.claude/skills/build-plugin-zip/SKILL.md)).

**Windows installer** (run on Windows)

```bash
node installer/build-win.mjs          # → dist-installer/Shipcove-Setup-<version>.exe
```

The script installs and builds the engine and app, builds the plugin ZIP
(bundled inside the installer), and runs electron-builder (NSIS, x64).
Options:

- `--skip-install` reuses the existing `node_modules` in `engine/` and `app/`.
- `--dir` builds only the unpacked app (`dist-installer/win-unpacked/`). This
  also works on Linux and macOS, which is handy for checking packaging.
- `SHIPCOVE_PLUGIN_ZIP=<path>` bundles a prebuilt plugin ZIP instead of building one.

**Linux packages** (run on Linux)

```bash
node installer/build-linux.mjs        # → dist-installer/Shipcove-<version>-amd64.deb
                                      #   and dist-installer/Shipcove-<version>-x86_64.AppImage
```

Same steps and options as the Windows script (`--dir` gives
`dist-installer/linux-unpacked/`). To launch a package the way CI does, with a
throwaway keyring and a stand-in Studio site:

```bash
sudo apt install ./dist-installer/Shipcove-<version>-amd64.deb
XDG_CURRENT_DESKTOP=GNOME SHIPCOVE_SMOKE_REQUIRE_STORAGE=1 \
  e2e/scripts/with-desktop.sh node installer/scripts/smoke-packaged.mjs /usr/bin/shipcove
```

Code signing is off by default. It turns on when `SHIPCOVE_SIGN_COMMAND` and
`SHIPCOVE_SIGN_PUBLISHER` are set. [docs/CODE-SIGNING.md](docs/CODE-SIGNING.md)
explains the options for removing the SmartScreen warning, what they cost,
and how to switch signing on.

## Testing

Run the checks for every package you touch before you open a pull request.

| Package | Command (from the repository root) | What it runs |
|---|---|---|
| Engine | `cd engine && npm run typecheck && npm test` | Type-check and vitest unit tests (108) |
| App | `cd app && npm run typecheck && npm run lint && npm test` | Type-check, ESLint and vitest unit tests (127) |
| App smoke | `cd app && npm run build && npm run smoke` | Launches the built app, visits every screen, saves screenshots to `app/screenshots/` |
| Plugin | `php plugin/tests/unit/run.php` | Plain-PHP unit tests, no WordPress needed (247) |
| Plugin (Composer) | `cd plugin && composer test && composer lint` | The same unit tests, and `php -l` on every file |
| End-to-end | `node e2e/run.mjs` | Full publish, rollback and security checks against real Docker sites |

The counts are from `main` at the time of writing. On Linux, run the smoke test
under a virtual display:

```bash
cd app && SHIPCOVE_SMOKE_DISABLE_GPU=1 xvfb-run -a npm run smoke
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
request and on pushes to `main` and `shipcove/**` branches:

| Job | Runs on |
|---|---|
| Engine: install, type-check, unit tests, build | Ubuntu, Windows |
| App: install, lint, type-check, unit tests, build; on Windows also the smoke test | Ubuntu, Windows |
| Plugin: syntax check, unit tests, committed ZIP matches the source | PHP 7.4, 8.1, 8.3 |
| End-to-end: SQLite v3 → MySQL 8, SQLite v2 → MySQL 8, SQLite v3 → MariaDB 10.11, and SQLite v3 → MySQL 8 through the desktop app | Ubuntu |
| Windows installer: build, silent install, launch, uninstall | Windows |
| Linux packages: build the `.deb` and AppImage, install the `.deb`, launch both (engine, keyring, a Studio site in `~/Studio`), remove the `.deb` | Ubuntu |

Every pull request also gets security checks: CodeQL, Semgrep and dependency
review ([docs/SECURITY-CHECKS.md](docs/SECURITY-CHECKS.md)). A pull request is
ready to merge only when every check is green.

## Project structure

```
Shipcove/
├── app/                  Desktop app for Windows and Linux (Electron + React + Tailwind + Vite)
│   ├── src/main/         Electron main process: IPC handlers, publish runs, encrypted target store
│   ├── src/preload/      The only bridge to the window (exposes window.shipcove)
│   ├── src/renderer/     React UI: screens/, components/, state/, styles.css (design tokens)
│   ├── src/shared/       IPC channel names, types and validation shared by both sides
│   ├── scripts/          build-main.mjs (esbuild) and smoke.mjs (launches the app)
│   └── test/             vitest unit tests
├── engine/               @shipcove/engine: Studio detection, export, packaging, upload, deploy (+ CLI)
│   ├── src/studio/       Finds Studio sites, runs the Studio CLI, reads wp-config
│   ├── src/db/           SQLite reader, SQLite → MySQL converter, dump checker
│   ├── src/package/      File rules, ZIP builder, manifest, package verifier
│   ├── src/http/         Request signing, HTTP client, connection strings
│   ├── src/deploy/       Chunked uploader, deploy / rollback / history
│   ├── src/cli.ts        The shipcove-engine command line
│   └── test/             vitest unit tests (+ opt-in integration tests)
├── plugin/               Shipcove Receiver WordPress plugin
│   ├── shipcove-receiver/  The plugin itself: REST API, runner steps, storage, admin page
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
| Engine | TypeScript on Node.js 24.x (`node:sqlite`), `yazl` / `yauzl` for ZIPs, `ignore` for `.deployignore` |
| Receiver plugin | PHP 7.4+ WordPress plugin, REST API under `shipcove/v1` |
| Protocol | HTTPS with HMAC-SHA256 signed requests ([docs/PROTOCOL.md](docs/PROTOCOL.md)) |
| Installer | electron-builder (NSIS for Windows x64; `.deb` and AppImage for Linux x64) |
| Tests | vitest, a plain-PHP test runner, a Docker Compose end-to-end suite, ESLint |
| CI and releases | GitHub Actions |

## Contributing

Contributions are welcome: bug fixes, tests, documentation, and reports from
hosts and control panels we haven't tested yet. Please read
**[CONTRIBUTING.md](CONTRIBUTING.md)** before you start. In short:

1. **Fork** the repository and clone your fork.
2. **Create a branch** from an up-to-date `main`, named `shipcove/<short-topic>`:
   ```bash
   git checkout -b shipcove/fix-upload-retry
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
- The renderer never imports `electron` or Node modules; everything goes through `window.shipcove`.
- Plugin PHP stays PHP 7.4 compatible and follows the WordPress coding style.
- Changing plugin PHP means bumping the plugin version and rebuilding the committed ZIP.
- Changing the wire format means updating [docs/PROTOCOL.md](docs/PROTOCOL.md) in the same PR.
- Never commit secrets, connection strings, real site addresses or personal data: the repository is public.

## Bug reports and feature requests

Found a bug, or have an idea? Please use
**[GitHub Issues](https://github.com/sayandey18/shipcove/issues)**.

- **[Report a bug](https://github.com/sayandey18/shipcove/issues/new?template=bug_report.yml)**:
  include the app and plugin versions, your control panel, what you did, what
  you expected and what happened, and any error code (codes that start with
  `shipcove_` come from the plugin). Check
  [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) first, since many errors
  have a known fix.
- **[Request a feature](https://github.com/sayandey18/shipcove/issues/new?template=feature_request.yml)**:
  describe the problem you want solved, not only the solution.
- **Tried Shipcove on cPanel or another control panel?** That is very useful
  either way; please open an issue and say how it went.

Never paste a connection string, access key, password or your live site's
private details into an issue: issues are public.

**Security problems:** please don't describe a vulnerability in a public
issue. Open an issue that only says you have a security report, and the
maintainer will arrange a private way to share the details. How Shipcove
protects a publish is described in [docs/SECURITY.md](docs/SECURITY.md).

### Working on open issues

- **Search first.** Before opening a new issue, search
  [all issues, open and closed](https://github.com/sayandey18/shipcove/issues?q=is%3Aissue),
  and add your details to an existing report instead of opening a duplicate.
- **Find something to work on.** Browse the
  [open issues](https://github.com/sayandey18/shipcove/issues), or start with
  ones labelled
  [`good first issue`](https://github.com/sayandey18/shipcove/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)
  or [`help wanted`](https://github.com/sayandey18/shipcove/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22).
- **Say you're on it.** Leave a comment on the issue before you start, so two
  people don't fix the same thing, and link the issue from your pull request
  (for example `Fixes #12`).

## Release process

Releases are published by the
[Release workflow](.github/workflows/release.yml), started by hand on `main`
by the maintainer. It does not build anything itself: it takes the Windows
installer, the Linux `.deb` and AppImage, their update files (`latest.yml`,
the installer's `.blockmap`, `latest-linux.yml`) and the plugin ZIP from the
green CI run on the same commit, checks the plugin ZIP against its committed
checksum and the update files against the packages, writes `SHA256SUMS`,
creates the tag and publishes the release (a pre-release by default), then
downloads every file again to verify it.

- The tag is `v` + the app version in `app/package.json` (for example `v0.3.0`).
- The plugin has its own version (currently 1.3.1), set in the plugin header,
  `SHIPCOVE_RECEIVER_VERSION` and `readme.txt`.
- The release text comes from `docs/release-notes/<tag>.md`, which must exist.
- Every release so far is a pre-release while Shipcove is being tested.
- **Publishing a release is what makes installed copies offer the update**
  (pre-releases included, while **Include test releases** is on). Don't rename
  or delete the update files on a published release: installed copies would
  stop finding the update.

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

- **Publishing replaces the live site's content.** Posts, pages, products and
  settings come from Studio. Production's user accounts are kept by default,
  and comments, WooCommerce HPOS orders and supported form entries (Gravity
  Forms, Formidable, WPForms) can be kept per publish, but there is no
  row-by-row merge.
- **Windows and Linux (64-bit) only** for the desktop app, no macOS. The Windows
  installer and the Linux packages are not signed yet.
- **Single-site WordPress only;** multisite is refused.
- WordPress core and `wp-config.php` on the live site are not updated.
- Only `wp-content/{themes,plugins,mu-plugins,uploads,languages,fonts}` are published.
- Backups live on the same server as the site; keep your host's own backups too.
- The app must stay open during a publish.
- Automatic updates need a copy installed from a release that has them; older versions are updated by hand once. A `.deb` update asks for your password.

## License

Shipcove is free software, released under the
**[GNU General Public License, version 2 or (at your option) any later version](LICENSE)**
(GPL-2.0-or-later). This covers the whole repository: the desktop app, the
engine, the Shipcove Receiver plugin, the installer scripts and the tests.
By contributing, you agree that your contributions are released under the
same license.

The Shipcove logo is original artwork made for Shipcove; it is not the WordPress
logo.

## Trademarks

Shipcove is an independent project and is not affiliated with, endorsed by or sponsored by the WordPress Foundation, Automattic Inc., WordPress.com, WordPress Studio, Plesk or any other company named here. WordPress is a trademark of the WordPress Foundation. All other trademarks belong to their respective owners. Names are used only to describe compatibility.
