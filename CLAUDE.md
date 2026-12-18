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
- Each package has its own `AGENTS.md` with rules for that folder. Read it
  when you work there.
- Run the checks for every package you touched before you open a PR (see
  "Setup and commands" in AGENTS.md).
