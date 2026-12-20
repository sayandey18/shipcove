---
name: cut-release
description: Prepare and publish a new Shipcove version (Windows installer, Linux .deb and AppImage, receiver plugin ZIP) through the Release workflow. Use only when the project owner asks for a release.
---

# Cut a Shipcove release

A release is a GitHub release with `Shipcove-Setup-<version>.exe`,
`Shipcove-<version>-amd64.deb`, `Shipcove-<version>-x86_64.AppImage`,
`shipcove-receiver-<plugin version>.zip`, `SHA256SUMS`, and the update files
installed copies read to update themselves: `latest.yml`,
`Shipcove-Setup-<version>.exe.blockmap` and `latest-linux.yml`. Publishing the
release is what makes installed copies offer it in Settings → Updates
(pre-releases too, while "Include test releases" is on), so never publish one
by mistake, and never rename or delete those update files afterwards. It is built from the
artifacts of a green CI run on `main`, never on a laptop. Only release when the
owner asks.

## 1. Prepare a version PR

On a branch `shipcove/release-v<version>`:

1. Pick the version. Bug fixes bump the patch (`0.2.1` → `0.2.2`), new
   features the minor. The tag is `v` + the app version.
2. App version: set `"version"` in `app/package.json` and **both** `"version"`
   fields at the top of `app/package-lock.json`. Do not change the engine
   version (it stays `0.1.0`).
3. If the plugin changed since the last release and has not been bumped yet,
   follow `.claude/skills/build-plugin-zip/SKILL.md` first.
4. Write `docs/release-notes/v<version>.md`. Copy the shape of the latest one:
   - the bold test-release banner (keep it while Shipcove is still a test
     release; see the latest notes for its current wording),
   - `## What's fixed` / `## What's new`, in plain words, what a user notices,
   - `## Updating from v<previous>` (Settings → Updates in the app, or
     reinstall it for versions without automatic updates; upload the new
     plugin ZIP if the plugin changed, and its version). The text under the
     release's heading is what the app shows as "What's new", so keep its
     first lines useful on their own,
   - `## What to download` (the Windows `.exe`, the Linux `.deb` and AppImage,
     the plugin ZIP and `SHA256SUMS`),
   - `## What was tested` (the CI and e2e runs on the release commit),
   - `## Known limits` (link `docs/KNOWN-LIMITATIONS.md`).
5. Update `docs/TESTING.md`, `docs/TROUBLESHOOTING.md` or
   `docs/KNOWN-LIMITATIONS.md` if the release changes them.
6. Run every package's checks (root `AGENTS.md`), open the PR, get it
   reviewed and merged.

## 2. Run the Release workflow

After the merge commit's CI run on `main` is green, and if anything in
`app/package-lock.json`, `engine/package-lock.json`, `installer/` or the
workflows changed since the last release, start with a dry run. It runs every
check below on that CI run's files and stops before the tag, so nothing is
published:

```bash
gh api -X POST repos/sayandey18/shipcove/actions/workflows/release.yml/dispatches \
  -f ref=main -f 'inputs[tag]=v<version>' -f 'inputs[dry_run]=true'
```

When the dry run is green, publish:

```bash
gh api -X POST repos/sayandey18/shipcove/actions/workflows/release.yml/dispatches \
  -f ref=main -f 'inputs[tag]=v<version>'
# add -F 'inputs[prerelease]=false' only when the owner says it is a full release
```

The workflow refuses to run if the tag does not match `app/package.json`, the
plugin's `.sha256` or the release notes are missing, the tag or release
already exists, or there is no successful CI push run on that commit. It then
takes the Windows installer, the Linux packages and the plugin ZIP from that
CI run, checks the plugin ZIP against the committed checksum, writes `SHA256SUMS`,
publishes (pre-release by default) and downloads the files again to verify
them.

## 3. Check it yourself

1. Watch the run: `gh api repos/sayandey18/shipcove/actions/workflows/release.yml/runs?per_page=1`.
2. List the release assets:
   `gh api repos/sayandey18/shipcove/releases/tags/v<version>`.
3. Download each asset into a new empty folder through the REST asset API
   (`gh api -H 'Accept: application/octet-stream' repos/sayandey18/shipcove/releases/assets/<id> > <name>`;
   `gh release download` needs GraphQL, which may be blocked) and run
   `sha256sum -c SHA256SUMS`.
4. Confirm the plugin ZIP's checksum equals `plugin/dist/shipcove-receiver-<plugin version>.zip.sha256`.
5. Run `node installer/scripts/check-update-files.mjs <that folder> <version>`:
   `latest.yml` and `latest-linux.yml` must name the version and match the
   `.exe`, `.deb` and AppImage, or installed copies can't update to it.

Report the release link, the file names and that the checksums matched.
