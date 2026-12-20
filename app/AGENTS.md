# app/AGENTS.md

Rules for the Electron desktop app. Read the root `AGENTS.md` and `DESIGN.md` first.

## Structure

- `src/main/` runs in Node with full access: `main.ts` (window, IPC
  registration), `handlers.ts` (one plain function per IPC channel),
  `run-manager.ts` (one deploy or rollback at a time, streams `RunMessage`s),
  `targets-store.ts` (targets with secrets encrypted by `safeStorage`),
  `settings-store.ts` (preferences, last selection, site folders),
  `updater.ts` + `updater-backend.ts` + `update-support.ts` (app updates
  through electron-updater and GitHub Releases), `login-item.ts` (start at
  sign-in), `security.ts` (hardening, trusted sender check),
  `errors.ts` (`AppError`, `toErrorPayload`, `registerSecret`,
  `redactSecrets`), `engine/` (adapter interface, real engine wiring).
- `src/preload/preload.ts` is the only bridge. It exposes `window.shipcove`
  (the `ShipcoveApi` interface) and nothing else.
- `src/renderer/` is a sandboxed React app. It may import only from
  `renderer/` and `shared/`, never `electron`, `node:*` or `main/` (ESLint
  `no-restricted-imports` enforces this).
- `src/shared/` holds types, IPC channel names and validation used by both sides.

## Adding something the renderer can ask for

Follow `.claude/skills/add-ipc-channel/SKILL.md`. In short: add the channel to
`IPC` and the method to `ShipcoveApi` in `shared/ipc.ts`, map it in
`preload.ts`, implement it in `handlers.ts` (validate every argument with
`shared/validation.ts`; never trust a path or id from the renderer), and test
it in `test/handlers.test.ts` with the fakes in `test/helpers/fakes.ts`. `main.ts`
registers every channel in `IPC` automatically and refuses calls from any frame
other than the app's own page.

## Rules

- Handlers return values or throw `AppError(code, message, hint?)`. The IPC
  wrapper turns errors into `{ ok: false, error }` with secrets redacted.
- A deploy takes the site id from the last detection and looks up the path in
  main. The renderer never sends a filesystem path to deploy.
- Secrets: call `registerSecret` as soon as one is in memory, and never put
  one in a return value, a `RunMessage`, a log line or an error. The renderer
  only sees `hasSecret`.
- If `safeStorage` is unavailable or uses `basic_text`, refuse to save a
  secret and show the secure-storage warning.
- Updates: nothing downloads without the user's click, installing is refused
  while `RunManager` has a run, and the page only ever gets `UpdateState`
  (no download URL, no token). Release notes from GitHub are turned into plain
  text in main (`releaseNotesToText`); never render them as HTML.
- Keep `security.ts` and the CSP in `src/renderer/index.html` as they are unless the PR is
  about them. Vite settings (`assetsInlineLimit: 0`, no module preload
  polyfill) exist to satisfy the CSP.
- UI: build with `components/ui.tsx` and the tokens in `styles.css`. See
  `DESIGN.md`. Check light and dark.
- TypeScript is strict with `noUncheckedIndexedAccess`. No `any`.
- The app depends on `@shipcove/engine` through `file:../engine`: build the
  engine before installing or building the app.
- electron-updater 6 still requires the deprecated `lodash.isequal`.
  `overrides` in `package.json` installs `fast-deep-equal` under that name
  instead (checked by `test/updater-isequal.test.ts`). Remove the override and
  the test once electron-updater drops the package (its 7.0 pre-releases have).
- `allowScripts` in `package.json` lists the dependencies whose install
  scripts npm 11 and later may run (only `esbuild`). If a new dependency needs
  one, review it and add it with `npm install-scripts approve <name>`.
  `electron-winstaller` is denied (`false`): it comes with electron-builder for
  Squirrel installers, which Shipcove does not build (Windows uses NSIS).
- electron-builder is an exact devDependency (`26.18.0`), so the tool that
  builds the installers and the update files, and everything it pulls in, is
  pinned by `package-lock.json` and seen by the security checks.
  `installer/lib/stage.mjs` uses this copy and stops if it is missing; it never
  downloads one with npx. Change its version only on purpose, together with
  electron-updater, and check the installer, Linux package and update tests.
  It is a build tool: electron-builder leaves devDependencies out of the
  packaged app.

## Checks

```bash
cd ../engine && npm ci && npm run build && cd ../app
npm ci && npm run typecheck && npm run lint && npm test && npm run build
SHIPCOVE_SMOKE_DISABLE_GPU=1 xvfb-run -a npm run smoke   # Linux; `npm run smoke` on Windows
```

The smoke test and `e2e/lib/app-driver.mjs` click through the app by
accessible names. If you rename a button, label or heading, update both (see
DESIGN.md, "Names the tests depend on").

Bump `version` in `package.json` and `package-lock.json` (both fields) only as
part of a release (`.claude/skills/cut-release/`).
