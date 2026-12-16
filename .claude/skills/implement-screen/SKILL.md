---
name: implement-screen
description: Build or change a screen, dialog or state in the WPShip desktop app so it matches DESIGN.md and the Figma reference, works in light and dark, is accessible, and keeps the smoke and e2e tests working. Use for any visible UI change in app/src/renderer.
---

# Implement or change a screen

## Before you start

1. Read `DESIGN.md` (tokens, components, patterns, copy, accessibility).
2. Find the matching frame in `docs/design/screens/` (the table in
   `docs/design/README.md` lists them) and the measured values in
   `docs/design/figma-notes.md`. If the app already differs from a frame on
   purpose (the Publish "ready" screen), follow the app.
3. Read the current screen in `app/src/renderer/screens/` and the components
   in `app/src/renderer/components/ui.tsx`.
4. Avoid calling Figma: the owner's account is on a limited plan. Work from
   the exported frames. Ask before changing the Figma file.

## Build it

- Compose from `ui.tsx` (`PageHeader`, `Card`, `Button`, `Field`, `Alert`,
  `ErrorBox`, `EmptyState`, `Skeleton`, `Modal`, `PickMenu` …). If something
  is missing, add a variant to `ui.tsx`, not a one-off in the screen.
- Use token utilities only (`bg-surface`, `text-ink-2`, `border-line`,
  `bg-primary-tint`, `text-danger-ink` …). No hex values, no default Tailwind
  colours, no inline styles except computed sizes.
- Cover every state: loading (skeleton shaped like the content), empty (one
  sentence, one action), error (`ErrorBox` with hint and code, where the action
  was), blocked (action visible but disabled, reason and fix next to it),
  success.
- Copy: sentence case, plain words, buttons start with a verb, errors say
  what to do next. No exclamation marks or emoji.
- Accessibility: every control has a name (`IconButton` needs `label`),
  focus stays visible, dialogs use `Modal`, menus use `PickMenu`, colour is
  never the only signal.
- Data comes from `useStore()` (`state/store.tsx`) and `window.wpship` through
  `call(getApi()….)`. New main-process abilities need
  `.claude/skills/add-ipc-channel/`.
- Layout must work from the minimum window (960 × 640) to wide screens; the
  Publish screen switches to two columns at `min-[1100px]`.

## Keep the tests working

`app/scripts/smoke.mjs` and `e2e/lib/app-driver.mjs` find controls by
accessible name. If you rename or remove anything listed in DESIGN.md "Names
the tests depend on", update both scripts in the same PR, with anchored
regexes.

## Check it

```bash
cd engine && npm run build && cd ../app
npm run typecheck && npm run lint && npm test && npm run build
WPSHIP_SMOKE_DISABLE_GPU=1 xvfb-run -a npm run smoke   # screenshots in app/screenshots/
```

Look at the screenshots in light and dark (the theme switch is in the
sidebar footer) and at a narrow window. Compare with the Figma frame. Attach
before/after screenshots to the PR description; use only fake site names and
addresses in them.
