#!/usr/bin/env bash
# Merge one pull request into main if, and only if, everything on it is green.
# Called by .github/workflows/auto-merge.yml; see docs/AUTO-MERGE.md.
#
# Usage: auto-merge.sh <pull request number>
# Needs: GH_TOKEN (contents, pull-requests and actions write), REPO (owner/name).
# DRY_RUN=1 checks everything and reports, but merges nothing.
#
# Exit code 0 means "nothing went wrong": merged, or not ready yet, or not
# allowed to auto-merge. It fails only when the GitHub API does.
set -euo pipefail

PR="${1:-}"
if ! [[ "$PR" =~ ^[0-9]+$ ]]; then
  echo "::error::Not a pull request number: $PR"
  exit 1
fi

HOLD_LABEL="hold"
WORKFLOWS=("CI" "Security")
# Check runs that must exist on the commit and have passed.
REQUIRED_CHECKS=("CI passed" "Security passed" "CodeQL")
# How long to wait for GitHub's "CodeQL" check to appear after Security ends.
WAIT_SECONDS=300

say() { echo "PR #$PR: $*"; }
skip() { say "not merged: $*"; exit 0; }

pr_json=$(gh api "repos/$REPO/pulls/$PR")
field() { echo "$pr_json" | jq -r "$1"; }

[ "$(field .state)" = open ] || skip "it is $(field .state)"
[ "$(field .base.ref)" = main ] || skip "it targets $(field .base.ref), not main"
[ "$(field .head.repo.full_name)" = "$REPO" ] || skip "it comes from a fork; forks are merged by hand"
[ "$(field .draft)" = false ] || skip "it is a draft"
case "$(field .author_association)" in
  OWNER|MEMBER|COLLABORATOR) ;;
  *) skip "it was opened by someone without write access ($(field .author_association))" ;;
esac
if echo "$pr_json" | jq -e --arg l "$HOLD_LABEL" '[.labels[].name] | index($l)' > /dev/null; then
  skip "it has the \"$HOLD_LABEL\" label"
fi
[ "$(field .mergeable)" != false ] || skip "it has merge conflicts with main"

SHA=$(field .head.sha)
say "newest commit $SHA"

# 1. CI and Security both ran on this commit for the pull request and passed.
for wf in "${WORKFLOWS[@]}"; do
  run=$(gh api "repos/$REPO/actions/runs?head_sha=$SHA&event=pull_request&per_page=100" \
    | jq -c --arg wf "$wf" '[.workflow_runs[] | select(.name == $wf)] | sort_by(.created_at) | last // empty')
  [ -n "$run" ] || skip "the $wf workflow has not run on $SHA yet"
  status=$(echo "$run" | jq -r .status)
  conclusion=$(echo "$run" | jq -r .conclusion)
  [ "$status" = completed ] || skip "the $wf workflow is still $status"
  [ "$conclusion" = success ] || skip "the $wf workflow ended with $conclusion"
done

# 2. Every check run on the commit has finished and none failed. The required
#    ones must be there. GitHub adds "CodeQL" shortly after Security ends, so
#    wait a little for it.
deadline=$(( $(date +%s) + WAIT_SECONDS ))
while :; do
  checks=$(gh api --paginate "repos/$REPO/commits/$SHA/check-runs?per_page=100" --jq '.check_runs[]' | jq -s '
    # Keep the newest run of each check name (re-runs replace older ones).
    group_by(.name) | map(sort_by(.started_at // "") | last)
    | map(select(.name != "Merge when green"))')
  missing=()
  for name in "${REQUIRED_CHECKS[@]}"; do
    echo "$checks" | jq -e --arg n "$name" 'map(select(.name == $n)) | length > 0' > /dev/null || missing+=("$name")
  done
  pending=$(echo "$checks" | jq -r 'map(select(.status != "completed") | .name) | join(", ")')
  if [ ${#missing[@]} -eq 0 ] && [ -z "$pending" ]; then
    break
  fi
  if [ "$(date +%s)" -ge "$deadline" ]; then
    [ ${#missing[@]} -eq 0 ] || skip "these checks never appeared: ${missing[*]}"
    skip "these checks are still running: $pending"
  fi
  say "waiting for: ${missing[*]:-} ${pending}"
  sleep 20
done

failed=$(echo "$checks" | jq -r 'map(select(.conclusion != "success" and .conclusion != "skipped" and .conclusion != "neutral") | "\(.name) (\(.conclusion))") | join(", ")')
[ -z "$failed" ] || skip "these checks did not pass: $failed"
for name in "${REQUIRED_CHECKS[@]}"; do
  c=$(echo "$checks" | jq -r --arg n "$name" 'map(select(.name == $n))[0].conclusion')
  [ "$c" = success ] || skip "\"$name\" ended with $c"
done
total=$(echo "$checks" | jq 'length')

# 3. Old-style commit statuses, if any service sets them, are all green.
statuses=$(gh api "repos/$REPO/commits/$SHA/status")
if [ "$(echo "$statuses" | jq .total_count)" -gt 0 ]; then
  [ "$(echo "$statuses" | jq -r .state)" = success ] || skip "a commit status is $(echo "$statuses" | jq -r .state)"
fi

# 4. Nothing changed while we looked.
now=$(gh api "repos/$REPO/pulls/$PR")
[ "$(echo "$now" | jq -r .head.sha)" = "$SHA" ] || skip "a new commit arrived; it will be checked when its checks finish"
if echo "$now" | jq -e --arg l "$HOLD_LABEL" '[.labels[].name] | index($l)' > /dev/null; then
  skip "the \"$HOLD_LABEL\" label was just added"
fi
[ "$(echo "$now" | jq -r .draft)" = false ] || skip "it was just turned into a draft"

if [ "${DRY_RUN:-}" = 1 ]; then
  say "would merge now: all $total checks passed (check only, nothing merged)"
  exit 0
fi

# 5. Merge. Passing the commit makes GitHub refuse if the branch moved.
title=$(echo "$now" | jq -r .title)
if ! out=$(gh api -X PUT "repos/$REPO/pulls/$PR/merge" \
      -f sha="$SHA" -f merge_method=merge \
      -f commit_title="Merge pull request #$PR: $title" 2>&1); then
  say "GitHub refused the merge: $out"
  exit 0
fi
merge_sha=$(echo "$out" | jq -r .sha)
say "merged as $merge_sha"

gh api -X POST "repos/$REPO/issues/$PR/comments" -f body="Merged automatically. All $total checks on $SHA passed, including CI, CodeQL, Semgrep, dependency review and (when switched on) the Claude security review.

To keep a pull request from merging on its own, open it as a draft or add the \`$HOLD_LABEL\` label. See docs/AUTO-MERGE.md." > /dev/null

# 6. A merge made by this workflow doesn't start the "push to main" runs, so
#    start CI and Security on main by hand. The Release workflow needs a green
#    CI run on the merge commit.
for wf in ci.yml security.yml; do
  gh api -X POST "repos/$REPO/actions/workflows/$wf/dispatches" -f ref=main > /dev/null \
    && say "started $wf on main" || echo "::warning::Could not start $wf on main; run it from the Actions tab."
done
