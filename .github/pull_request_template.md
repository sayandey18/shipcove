<!-- Write for someone who does not read code. Plain words, short sentences. -->

## Before

What a user saw or could not do.

## After

What a user sees or can do now.

## What changed

One or two sentences on how it works now.

## How it was checked

- [ ] Engine: `npm run typecheck`, `npm test`, `npm run build`
- [ ] App: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, smoke test
- [ ] Plugin: `php plugin/tests/unit/run.php`, ZIP rebuilt and matches `plugin/dist`
- [ ] End-to-end: `node e2e/run.mjs` (or the CI End-to-end jobs)
- [ ] Website: `cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run e2e`
- [ ] Not needed (docs only)

Results and anything that was not tested:

## Risk and rollback

What could go wrong on a live site, and how to undo it.

## Versions

- App version: unchanged / now x.y.z
- Plugin version: unchanged / now x.y.z (ZIP rebuilt and committed)
- Release notes: `docs/release-notes/vx.y.z.md` updated / not needed

## Docs

- [ ] `docs/PROTOCOL.md` (wire format changed)
- [ ] `docs/SETUP.md`, `docs/TROUBLESHOOTING.md`, `docs/KNOWN-LIMITATIONS.md`
- [ ] `DESIGN.md` (UI rules changed), screenshots below
- [ ] Nothing to update
