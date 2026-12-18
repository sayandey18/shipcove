# Design reference

Pictures of the current Shipcove design, so agents and contributors can see it
without running the app. The rules are in [`DESIGN.md`](../../DESIGN.md), and
the code is the source of truth for every value.

- [`studio-frame/`](studio-frame/): the app and the receiver plugin's admin
  page as they look since the December 2026 redesign (version 0.4.0, plugin
  1.0.6). Its README says what each picture shows.
- Every other screen and state: run the app's smoke test, which saves a
  screenshot of each screen to `app/screenshots/` (see "Changing the design"
  in `DESIGN.md`).

The original Figma file predates the redesign and is no longer the reference.
Its exports were removed from this folder; they are still in the git history
before this change if you need to compare.
