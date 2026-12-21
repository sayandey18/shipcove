# Third-party notices for `.claude/`

The files listed here are Anthropic's official Claude Code skills, slash
commands and subagents. They are copied **unchanged** from Anthropic's public
repositories and are licensed under the **Apache License 2.0**, not under
Shipcove's GPL-2.0-or-later. A copy of that license is in
[`LICENSE-APACHE-2.0.txt`](LICENSE-APACHE-2.0.txt); each skill folder also
keeps its own `LICENSE.txt`, as upstream ships it.

Copyright Anthropic, PBC. Licensed under the Apache License, Version 2.0
(http://www.apache.org/licenses/LICENSE-2.0). Distributed on an "AS IS"
basis, without warranties or conditions of any kind.

Everything else in `.claude/` (`skills/add-ipc-channel`, `add-rest-endpoint`,
`build-plugin-zip`, `cut-release`, `implement-screen`, `open-pr`,
`run-e2e-locally`, `safe-db-change` and this file) is Shipcove's own.

## Source

All files come from
[anthropics/claude-plugins-official](https://github.com/anthropics/claude-plugins-official)
at commit `c9308d8f85c0dd11919e9c9620743e5246980241`. The `frontend-design`
skill is identical to the copy in
[anthropics/skills](https://github.com/anthropics/skills) at commit
`c82f95bc9d46711013adb11f692bcd915f559ce0`.

| File in this repo | Upstream path (under `plugins/`) |
|---|---|
| `skills/frontend-design/` | `frontend-design/skills/frontend-design/` |
| `skills/claude-md-improver/` | `claude-md-management/skills/claude-md-improver/` (`LICENSE.txt` is the plugin's `LICENSE`) |
| `commands/code-review.md` | `code-review/commands/code-review.md` |
| `commands/review-pr.md` | `pr-review-toolkit/commands/review-pr.md` |
| `commands/feature-dev.md` | `feature-dev/commands/feature-dev.md` |
| `commands/revise-claude-md.md` | `claude-md-management/commands/revise-claude-md.md` |
| `agents/code-simplifier.md` | `code-simplifier/agents/code-simplifier.md` |
| `agents/code-reviewer.md` | `pr-review-toolkit/agents/code-reviewer.md` |
| `agents/comment-analyzer.md` | `pr-review-toolkit/agents/comment-analyzer.md` |
| `agents/pr-test-analyzer.md` | `pr-review-toolkit/agents/pr-test-analyzer.md` |
| `agents/silent-failure-hunter.md` | `pr-review-toolkit/agents/silent-failure-hunter.md` |
| `agents/type-design-analyzer.md` | `pr-review-toolkit/agents/type-design-analyzer.md` |
| `agents/code-explorer.md` | `feature-dev/agents/code-explorer.md` |
| `agents/code-architect.md` | `feature-dev/agents/code-architect.md` |

Two upstream files were left out because their names clash and another copy
covers them: `pr-review-toolkit/agents/code-simplifier.md` (same instructions
as the standalone `code-simplifier` plugin) and
`feature-dev/agents/code-reviewer.md` (`/feature-dev` uses the
`pr-review-toolkit` reviewer instead).

## Updating

Copy the files again from the same upstream paths, keep them unchanged, and
update the commit hashes above. If you ever edit one of these files, add a
line at the top saying it was changed, as the Apache License asks.
