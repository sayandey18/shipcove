# Shipcove desktop app (`/app`)

The desktop app for Windows and Linux you use to publish a WordPress Studio
site to a live WordPress site that runs the Shipcove receiver plugin.

## What it does

- **Studio sites**: lists the WordPress Studio sites the engine finds on this
  computer, plus any folders you add by hand. Studio sites use SQLite; the app
  never assumes MySQL.
- **Target hosts**: saves any number of production sites (name, https URL,
  key ID, secret). Paste the plugin's `shipcove1.…` connection string to fill
  the form. Secrets are encrypted with Electron `safeStorage` (Windows DPAPI,
  tied to your Windows account; on Linux the desktop keyring through the
  Secret Service, such as GNOME Keyring or KWallet) and never sent back to
  the window after save.
  "Test connection" calls the plugin's `GET /status`. "Save plugin ZIP…" hands
  you the receiver plugin bundled with the installer or Linux package.
- **Publish**: pick a site and a target, press **Publish to live site**, confirm
  the source and the production URL, and choose whether to keep production's
  users. Progress shows each step (export, package, upload, then the server's
  steps from `docs/PROTOCOL.md`), a progress bar, a live log and any error with
  its code and hint. You can cancel; the engine decides what is still safe to stop.
- **History**: the server's job list per target. A completed job whose backup
  still exists can be rolled back, after a confirm step.

The app only reports success when the engine's call resolves, which the engine
does only after the server says the job completed.

## Layout

| Path | What |
| --- | --- |
| `src/main/` | Electron main process: window, IPC handlers, encrypted target store, run manager |
| `src/main/engine/` | The only place the app touches the deployment engine: `adapter.ts` is the contract, `real.ts` maps it onto `@shipcove/engine` |
| `src/preload/` | The typed bridge exposed as `window.shipcove` |
| `src/renderer/` | React + Tailwind UI |
| `src/shared/` | Types, IPC channel names, validation shared by both sides |
| `test/` | Unit tests (Vitest) |
| `scripts/` | esbuild bundling for main and preload, the Electron smoke test |

## Security

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
  no webviews, no new windows, no navigation away from the app, all
  permission requests denied, strict Content-Security-Policy
  (`default-src 'none'; script-src 'self'; style-src 'self'`).
- The renderer can only call the named functions in `src/shared/ipc.ts`.
  Every handler checks that the call comes from the app's own page and
  validates its arguments. Deploys take a site **id** from the last
  detection, never a path from the window.
- Secrets are decrypted only in the main process, for one engine call at a
  time, and scrubbed from any log line or error sent to the window.
- On Linux the app refuses to save secrets when Electron falls back to its
  `basic_text` store, because that is not real encryption.

## The engine

The app uses `@shipcove/engine` from the `/engine` folder of this repository
(`"@shipcove/engine": "file:../engine"` in devDependencies). esbuild compiles
it into `dist/main/main.cjs`, so the packaged app carries no separate copy.
Build the engine before the app:

```bash
cd engine && npm ci && npm run build
```

`src/main/engine/real.ts` turns the engine's events into the steps the
Publish screen shows (Export, Package, Upload, then the server's steps),
turns its error codes into messages with advice, and reads the server's
history. A job can be rolled back only when the server reports both its
database and its files backup as available.

## Develop

```bash
cd engine && npm ci && npm run build && cd ..
cd app
npm ci
npm run dev          # build, then start Electron
npm run typecheck
npm run lint
npm test             # unit tests, including the real engine against a closed local port
npm run build
npm run smoke        # launches the built app with a stand-in Studio site, checks every screen, writes screenshots/
```

On Linux CI run the smoke test under a virtual display:
`SHIPCOVE_SMOKE_DISABLE_GPU=1 xvfb-run -a npm run smoke`.

Set `SHIPCOVE_RECEIVER_ZIP=/path/to/shipcove-receiver.zip` to test
"Save plugin ZIP…" in a development build; the packaged app reads it from
its `resources` folder.

## Data on disk

In `%APPDATA%\Shipcove\` (Electron `userData`):

- `targets.json`: targets with the secret encrypted (base64 of the
  `safeStorage` output). If the file can't be read it is renamed
  `targets.json.corrupt-<time>` and a fresh one is started.
- `settings.json`: site folders you added by hand.

Moving `targets.json` to another user or computer (or resetting the Linux
keyring) makes the secrets unreadable; edit each target and paste the secret
again. On Linux the files are in `~/.config/Shipcove/`.
