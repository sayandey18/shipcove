---
name: open-pr
description: Finish a Shipcove change and open a pull request the project owner can review without reading code: run the right checks, fill in the PR template in plain words, and watch CI until it is green. Use at the end of every change.
---

# Open a pull request

The owner merges PRs but does not read code. The description is what they
review, so it must say plainly what changes for a user and how you know it
works.

## 1. Scope

- One concern per PR. If you found something unrelated, note it for a
  separate PR instead of folding it in.
- Branch from an up-to-date `main` as `shipcove/<short-topic>`. Never push to
  `main`.

## 2. Finish the change

- Tests for the change are in the same PR (see root `AGENTS.md`, "Testing
  expectations").
- Plugin PHP changed → version bump and rebuilt ZIP (`build-plugin-zip`).
- Wire format changed → `docs/PROTOCOL.md` updated (`add-rest-endpoint`).
- Visible UI changed → `DESIGN.md` rules followed, smoke and e2e selectors
  updated, screenshots taken (`implement-screen`).
- User-facing behaviour changed → `docs/SETUP.md`, `docs/TROUBLESHOOTING.md`,
  `docs/KNOWN-LIMITATIONS.md` and the next `docs/release-notes/v<version>.md`
  updated as needed.
- No secrets, real site addresses, personal data, `plugin/vendor/`,
  `composer.lock`, `node_modules/`, build output or screenshots with real data.

## 3. Run the checks for what you touched

```bash
# engine
cd engine && npm ci && npm run typecheck && npm test && npm run build && cd ..
# app (needs the engine built)
cd app && npm ci && npm run typecheck && npm run lint && npm test && npm run build && cd ..
# plugin
php plugin/tests/unit/run.php && bash plugin/scripts/build-zip.sh && git diff --exit-code plugin/dist
# deploy behaviour
node e2e/run.mjs
```

Docs-only changes need none of these, but check every command and path you
wrote actually exists.

## 4. Write the description

Fill in `.github/pull_request_template.md`:

- **Before** / **After**: what a user saw and will see, in plain words.
- **What changed**: one or two sentences, no jargon.
- **How it was checked**: the commands you ran and their results, and what CI
  will add.
- **Risk and rollback**: what could go wrong on a live site and how to undo it.
- **Versions**: app and plugin versions if they changed; "No release needed"
  otherwise.

## 5. Watch CI

Every job must be green ("CI passed" sums them up): Engine and App on Ubuntu and Windows, Plugin on PHP
7.4/8.1/8.3 (including "Committed plugin ZIP matches the source"), the four
End-to-end jobs, the Windows installer and the Linux packages. If a job fails,
read its log or uploaded report, fix the cause in the same branch and push
again. Never skip,
weaken or delete a test to get green.

Security (CodeQL, Semgrep, dependency review, Claude security review) must be
green too. A finding is fixed in the same branch, never silenced to get green.

## 6. Merge

When every check is green, the Auto-merge workflow merges the PR into `main`
by itself (`docs/AUTO-MERGE.md`). If the owner has to try something by hand
first (for example Plugin Check on a real site), open the PR as a draft or
add the `hold` label, and say in the description what is waiting. Answer
review comments with a fix or a clear reason. Never merge a PR by hand unless
the owner has said so.
