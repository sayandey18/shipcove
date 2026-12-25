---
name: build-plugin-zip
description: Bump the Shipcove Receiver plugin version and rebuild the committed plugin ZIP after any change to plugin/shipcove-receiver. Use whenever a PR touches the plugin's PHP or readme, or CI says the committed ZIP does not match the source.
---

# Bump the plugin and rebuild its ZIP

`plugin/dist/shipcove-receiver-<version>.zip` and its `.sha256` are committed.
CI rebuilds the ZIP on PHP 8.3 and fails if `plugin/dist` changes, and the
release workflow checks the published ZIP against the committed checksum. The
build is deterministic (sorted entries, fixed timestamps), so the same source
always gives the same bytes.

## Steps

1. Pick the new plugin version (patch bump for fixes: `1.0.3` → `1.0.4`).
   Bump once per release, not once per commit: if the version was already
   bumped since the last release, keep it and just rebuild.
2. `plugin/shipcove-receiver/shipcove-receiver.php`: the ` * Version:` header
   **and** `define( 'SHIPCOVE_RECEIVER_VERSION', '…' )`.
3. `plugin/shipcove-receiver/readme.txt`: `Stable tag:` and a new
   `= <version> =` Changelog entry in plain words. Keep the Installation
   instructions free of versioned ZIP filenames.
4. `plugin/README.md`: the ZIP file name.
   And `app/src/shared/receiver.ts`: `BUNDLED_RECEIVER_VERSION`. The app
   compares it with the version each live site reports and asks people with an
   older plugin to update; `app/test/receiver-version.test.ts` fails until it
   matches.
5. Remove the old build (the script does not delete it):
   ```bash
   git rm plugin/dist/shipcove-receiver-<old>.zip plugin/dist/shipcove-receiver-<old>.zip.sha256
   ```
6. Build and check:
   ```bash
   php plugin/tests/unit/run.php
   bash plugin/scripts/build-zip.sh
   bash plugin/scripts/build-zip.sh   # again: the sha256 must not change
   git status --short plugin/dist
   ```
7. Commit the new `.zip` and `.zip.sha256` with the source change.
8. Mention the new plugin version in the next `docs/release-notes/v<app>.md`
   ("Upload the new plugin ZIP, version x.y.z").

## Notes

- Never add a plugin header to `mu/shipcove-guard.php`.
- The installer gets its copy through `installer/scripts/build-plugin-zip.sh`,
  which builds the same ZIP and checks it (one top folder, no tests, header
  present, `php -l`). You do not need to run it for a plugin PR.
- If CI's "Committed plugin ZIP matches the source" fails on a PR that did not
  mean to change the plugin, something under `plugin/shipcove-receiver/` was
  changed by accident (line endings, a stray file). Revert it rather than
  rebuilding.
