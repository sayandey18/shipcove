# CLAUDE.md

The project guide for every agent is [AGENTS.md](AGENTS.md). It is imported
here so Claude Code loads it automatically:

@AGENTS.md

## Notes for Claude Code

- Before any UI work, read [DESIGN.md](DESIGN.md).
- Project skills live in `.claude/skills/`. Load the one that matches the job
  before starting it:
  - `cut-release`: publish a new Shipcove version.
  - `build-plugin-zip`: change the receiver plugin, bump its version and
    rebuild the committed ZIP.
  - `add-rest-endpoint`: add or change a `shipcove/v1` route on both sides of
    the wire.
  - `safe-db-change`: change how the database is imported, replaced, backed up
    or swapped.
  - `add-ipc-channel`: give the renderer a new ability through the preload bridge.
  - `implement-screen`: build or change a screen from DESIGN.md and the
    design reference in `docs/design/`.
  - `run-e2e-locally`: run the Docker end-to-end suite.
  - `open-pr`: check, describe and open a pull request.
- Anthropic's official review and design tools are also in `.claude/`
  (Apache 2.0, see `.claude/THIRD_PARTY_NOTICES.md`):
  - Skills: `frontend-design` (visual direction and UI copy where DESIGN.md
    or `web/AGENTS.md` leave room) and `claude-md-improver` (audit CLAUDE.md
    and AGENTS.md files).
  - Commands: `/code-review` (high-signal review of a pull request; posts to
    GitHub only with `--comment`), `/review-pr` (runs the review agents on
    your diff), `/feature-dev` (explore, design, build and review a larger
    feature) and `/revise-claude-md` (add what this session learned).
  - Agents: `code-simplifier`, `code-reviewer`, `silent-failure-hunter`,
    `pr-test-analyzer`, `comment-analyzer`, `type-design-analyzer`,
    `code-explorer` and `code-architect`.
  - Shipcove's own rules win. DESIGN.md and the approved website design beat
    `frontend-design`'s taste. Where an agent cites conventions from another
    project (Sentry error IDs, `logError`, "prefer the `function` keyword"),
    follow this repository's code and AGENTS.md instead. Run `/review-pr` or
    the `code-simplifier` agent before `open-pr`, never instead of the checks.
- Each package has its own `AGENTS.md` with rules for that folder. Read it
  when you work there.
- Run the checks for every package you touched before you open a PR (see
  "Setup and commands" in AGENTS.md).
