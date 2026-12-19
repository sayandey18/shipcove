# Contributing to Shipcove

Thank you for helping. Shipcove publishes people's live websites, so every change
is held to two rules: it must be **tested**, and it must be **explained in plain
words**. The maintainer reviews the pull request description, so it has to say
clearly what changes for a user and how you know it works.

This page is the short version. The full rules, the architecture and every
command are in [AGENTS.md](AGENTS.md) (written for people and AI agents alike),
with a further `AGENTS.md` inside each package. For anything visual, read
[DESIGN.md](DESIGN.md).

## Ways to help

- **Report a bug** or **request a feature** through
  [GitHub Issues](https://github.com/sayandey18/shipcove/issues/new/choose).
- **Try Shipcove on a host we haven't tested,** such as cPanel or another control
  panel, and tell us how it went in an issue.
- **Fix an open issue.** Good places to start are issues labelled
  [`good first issue`](https://github.com/sayandey18/shipcove/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)
  and [`help wanted`](https://github.com/sayandey18/shipcove/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22).
- **Improve the docs** in [`docs/`](docs/).

Before you open an issue, search
[all issues, open and closed](https://github.com/sayandey18/shipcove/issues?q=is%3Aissue)
to see if it is already reported. If it is, add your details there. Before you
start on an issue, leave a comment so nobody else works on the same thing.

Issues are public. Never paste a connection string (`shipcove1.…`), access key,
password, or private details of a live site. For a security problem, open an
issue that only says you have a security report, without the details, and the
maintainer will arrange a private way to share them.

## Set up

You need Node.js 22.5 or newer, PHP 7.4 or newer (8.x recommended), and, for
the end-to-end suite, Docker with Compose v2. The full list is in the
[README](README.md#development-setup).

```bash
git clone https://github.com/<your-username>/Shipcove.git
cd Shipcove
git remote add upstream https://github.com/sayandey18/shipcove.git

(cd engine && npm ci && npm run build)   # build the engine first: the app depends on it
(cd app && npm ci && npm run dev)        # build and open the desktop app
php plugin/tests/unit/run.php            # plugin unit tests
```

## Make a change

1. **Start from an up-to-date `main`** and create a branch named
   `shipcove/<short-topic>`:

   ```bash
   git fetch upstream
   git checkout -b shipcove/<short-topic> upstream/main
   ```

2. **Keep it to one concern.** If you find something unrelated, open an issue
   or a separate pull request for it.

3. **Add tests in the same pull request.**
   - Engine and app: vitest, in `engine/test/` and `app/test/`.
   - Plugin: `plugin/tests/unit/run.php`, or `plugin/tests/wp/` for tests that
     need WordPress.
   - Anything that touches publishing, rollback, maintenance mode, storage, URL
     replacement or permalinks: an end-to-end check in `e2e/` or
     `plugin/tests/wp/`.
   - A bug fix comes with a test that failed before the fix.

4. **Follow the project's rules.** The most important ones:
   - TypeScript is strict (`noUncheckedIndexedAccess`, no `any`), and the app
     passes ESLint.
   - The app's renderer never imports `electron`, `node:*` or main-process
     code. Everything goes through `window.shipcove` (the preload bridge).
   - Plugin PHP stays compatible with PHP 7.4 and follows the WordPress coding
     style (tabs, spaces inside parentheses, `array()`, Yoda conditions).
   - Every REST route uses `Shipcove_Auth::check` as its permission callback.
     Never weaken package validation or the SQL importer.
   - Never turn off TLS certificate checks, and never log a secret.
   - Changing plugin PHP means bumping the plugin version and rebuilding the
     committed ZIP (see
     [`.claude/skills/build-plugin-zip`](.claude/skills/build-plugin-zip/SKILL.md)),
     or CI fails.
   - Changing what goes over the wire means updating
     [docs/PROTOCOL.md](docs/PROTOCOL.md) in the same pull request.
   - Changing what a user sees or does means updating the docs too:
     [docs/SETUP.md](docs/SETUP.md),
     [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) or
     [docs/KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md).
   - Renaming a button or heading in the app means updating
     `app/scripts/smoke.mjs` and `e2e/lib/app-driver.mjs`, which find controls
     by their visible names.
   - The repository is public: no secrets, real site addresses, real customer
     data or personal details, and no `node_modules/`, `plugin/vendor/`,
     `composer.lock` or build output.

5. **Run the checks** for every package you touched:

   ```bash
   # Engine
   cd engine && npm ci && npm run typecheck && npm test && npm run build && cd ..
   # App (needs the engine built)
   cd app && npm ci && npm run typecheck && npm run lint && npm test && npm run build && cd ..
   # Plugin
   php plugin/tests/unit/run.php && bash plugin/scripts/build-zip.sh && git diff --exit-code plugin/dist
   # Publishing behaviour (Docker)
   node e2e/run.mjs
   ```

   Documentation-only changes need none of these, but check that every command,
   path and link you wrote really exists.

6. **Commit** with a short summary line, a blank line, then why the change is
   needed:

   ```
   Retry a chunk upload after a 502 from the proxy

   Some hosts return 502 for a moment while PHP-FPM restarts. The upload
   now waits and retries that chunk instead of failing the whole publish.
   ```

## Open a pull request

1. Push your branch to your fork and open a pull request against `main`.
2. Fill in the [pull request template](.github/pull_request_template.md):
   - **Before** and **After**: what a user saw, and what they see now.
   - **What changed**: one or two sentences, no jargon.
   - **How it was checked**: the commands you ran and their results.
   - **Risk and rollback**: what could go wrong on a live site, and how to undo it.
   - **Versions**: whether the app or plugin version changed.
3. Link the issue it fixes (for example `Fixes #12`).
4. Wait for CI. A pull request is ready only when every check is green.
5. The maintainer reviews and merges pull requests from forks. (Branches of
   this repository merge automatically once every check passes; see
   [`docs/AUTO-MERGE.md`](docs/AUTO-MERGE.md).)

## Releases

You don't need to bump the app version: the maintainer decides when to
release. If users will notice your change, add it to the release notes for the
next version in [`docs/release-notes/`](docs/release-notes/), or describe it in
your pull request so it can be added. How releases work is in the
[README](README.md#release-process) and in
[`.claude/skills/cut-release`](.claude/skills/cut-release/SKILL.md).

## License

Shipcove is released under the [GNU General Public License, version 2 or later](LICENSE)
(GPL-2.0-or-later). By opening a pull request, you agree that your
contribution is released under the same license.
