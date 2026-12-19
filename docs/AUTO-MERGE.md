# Automatic review and merge

Every pull request to `main` is checked by CI and by a set of security
scanners. When everything passes, the **Auto-merge** workflow merges it into
`main` on its own and leaves a comment saying so. Nobody has to press Merge.

## What has to pass

| Check | What it looks at | Fails when |
|---|---|---|
| **CI passed** | All 14 CI jobs: engine, app, plugin on PHP 7.4/8.1/8.3, the four end-to-end runs, the Windows installer and the Linux packages | Any job fails or is cancelled |
| **CodeQL** (GitHub's code scanning check) | TypeScript, JavaScript, Python and the workflow files | The pull request adds a high or critical security alert |
| **Semgrep** | The plugin's PHP (CodeQL can't read PHP) and the TypeScript | The pull request adds a finding of warning level or above |
| **Dependency review** | Packages added or upgraded in `package.json` / `composer.json` | A new package has a known vulnerability of moderate severity or worse |
| **Claude security review** | The change itself, read against the project's own security rules in [`.github/security-review/instructions.txt`](../.github/security-review/instructions.txt) | It reports any possible security problem, or it could not finish |
| **Security passed** | Sums up the four security jobs | Any of them fails |

The scanners only fail on what a pull request **adds**, so problems that were
already in `main` don't block new work. They are still listed on the
Security tab (CodeQL) and in the Semgrep job log on `main`.

The Claude security review is off until the `ANTHROPIC_API_KEY` repository
secret exists (see "Turn it on" below). While it is off, the job says so and
the other checks still apply.

## When a pull request merges on its own

The Auto-merge workflow ([`.github/workflows/auto-merge.yml`](../.github/workflows/auto-merge.yml),
rules in [`.github/scripts/auto-merge.sh`](../.github/scripts/auto-merge.sh))
runs each time CI or Security finishes. It merges only when **all** of these
are true:

- The pull request targets `main` and comes from a branch of this repository
  (not a fork) opened by someone with write access.
- It is not a draft and has no `hold` label.
- CI and Security both finished successfully on its newest commit, including
  "CI passed", "Security passed" and "CodeQL".
- No other check on that commit failed or is still running.
- It has no merge conflicts, and no new commit arrived while it was checked.

It merges with a normal merge commit ("Merge pull request #N: title"), the
same as merging by hand, then starts CI and Security on `main` so that the
Release workflow has a green run on the merge commit.

Pull requests from forks are never merged automatically. The maintainer reads
and merges them by hand.

## Keep a pull request from merging

Any of these stops it, at any time before it merges:

- **Open it as a draft**, or click "Convert to draft".
- **Add the `hold` label.** Remove the label to let it merge (the workflow
  checks again straight away).

Use one of these whenever something has to be tried by hand first, for
example running WordPress Plugin Check on a real site.

## Check a pull request without merging it

Actions → **Auto-merge** → **Run workflow**, enter the pull request number and
tick **Only check it**. The log says whether it would merge, and if not, why.

## Turn it on

The workflows start working once this pull request is merged. These settings
are the repository owner's to change:

1. **Protect `main`** (recommended): Settings → Rules → Rulesets → New ruleset
   → Import a ruleset, and choose
   [`.github/rulesets/protect-main.json`](../.github/rulesets/protect-main.json).
   It blocks force pushes and deleting `main`, requires a pull request for
   every change, and requires "CI passed", "Security passed" and no new high
   CodeQL alerts before anything merges, by hand or automatically. Repository
   admins can still merge a pull request past a failing check. If an older
   "Protect main" ruleset lists the 14 CI jobs by name, replace its list with
   these two checks.
2. **Create the `hold` label**: Issues → Labels → New label, name `hold`.
3. **Claude security review** (optional, billed to the Anthropic account that
   owns the key, once per push to a pull request): Settings → Secrets and
   variables → Actions → New repository secret, name `ANTHROPIC_API_KEY`. To
   use another model than the action's default, add a repository variable
   `CLAUDE_REVIEW_MODEL`.

Nothing else is needed: the workflows ask for the permissions they use.

## Turn it off

- To stop automatic merges but keep the checks: Actions → Auto-merge → "…" →
  **Disable workflow**.
- To stop the Claude review: delete the `ANTHROPIC_API_KEY` secret.
