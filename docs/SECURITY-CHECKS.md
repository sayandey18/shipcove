# Security checks on pull requests

Every pull request to `main` gets security checks on top of CI
([`.github/workflows/security.yml`](../.github/workflows/security.yml)). They
only report: nothing is merged automatically. The maintainer still reviews
and merges every pull request by hand.

## What is checked

| Check | What it looks at | Fails when |
|---|---|---|
| **CodeQL** (GitHub's code scanning check) | TypeScript, JavaScript, Python and the workflow files | The pull request adds a high or critical security alert |
| **Semgrep** | The plugin's PHP (CodeQL can't read PHP) and the TypeScript | The pull request adds a finding of warning level or above |
| **Dependency review** (OSV-Scanner) | Package versions in `web/package-lock.json`, `app/package-lock.json` and `engine/package-lock.json` | The pull request adds a package version with a known vulnerability |
| **Claude security review** | The change itself, read against the project's own security rules in [`.github/security-review/instructions.txt`](../.github/security-review/instructions.txt) | It reports any possible security problem (listed in a comment on the pull request), or it could not finish |
| **Security passed** | Sums up the four jobs above | Any of them fails |

CI also gets one summary check, **CI passed**, which is green only when all
14 CI jobs passed.

The scanners only fail on what a pull request **adds**, so problems that were
already in `main` don't block new work. CodeQL and OSV-Scanner list what they
find on the repository's Security tab; Semgrep lists findings on `main` in its
job log.

## Known vulnerabilities on main

A pull request check only sees what that pull request adds. A package that is
already on `main` can get a new advisory any day, with no pull request
touching it. So the **Known vulnerabilities on main (OSV)** job scans every
lockfile on `main` (website, app, engine) on each push to `main`, every Monday
morning (with the rest of the Security workflow) and when the workflow is run
by hand. It fails when any package there has a known vulnerability and lists
it on the Security tab under the `osv-scanner` tool. GitHub emails a failed
scheduled run to whoever last edited the schedule line in `security.yml`, and
the run shows as failed in the Actions tab. It never runs on pull requests, so
it can't block one, and it is not part of **Security passed**.

When it fails: open the run, note the package and advisory, and fix it in a
pull request (usually by updating the package that pulls it in). The plugin uses no outside PHP packages, so there is nothing of its
to scan for known vulnerabilities.

A pull request is ready to merge when both **CI passed** and **Security
passed** are green.

## Settings the owner turns on

1. **Claude security review** (optional; billed to the Anthropic account that
   owns the key, once per push to a pull request): Settings → Secrets and
   variables → Actions → New repository secret, name `ANTHROPIC_API_KEY`. To
   use another model than the action's default, add a repository variable
   `CLAUDE_REVIEW_MODEL`. While the secret is missing, the job says the review
   is off and passes. It runs only for pull requests from branches of this
   repository, never for forks.
2. **Protect `main`** (on since 19 December 2026, under Settings → Rules →
   Rulesets → "Protect main"). It blocks force pushes and deleting `main`,
   requires a pull request for every change, and before a pull request can be
   merged requires "CI passed", "Security passed", no new high CodeQL alerts
   and every review conversation resolved. Nobody can bypass these rules,
   repository admins included: there are no direct pushes to `main`, and a
   pull request with a failing check can't be merged until the check is
   fixed. If you rename the "CI passed" or "Security passed" check, change
   the ruleset's required checks to match.

## Turn a check off

Actions → **Security** → "…" → **Disable workflow** stops all of them. To stop
only the Claude review, delete the `ANTHROPIC_API_KEY` secret.
