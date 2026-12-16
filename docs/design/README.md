# Design reference

Exports of the WPShip Figma file (Page 1), taken on 2026-12-16, so agents and
contributors can see the intended design without Figma access. The rules that
go with them are in [`DESIGN.md`](../../DESIGN.md).

- `screens/` — every top-level frame at 1×. App screens are 1280 × 800.
  Images were reduced to 256 colours to keep the repository small; use them
  for layout and hierarchy, and take exact colours from `app/src/renderer/styles.css`.
- `figma-notes.md` — measured values (sizes, spacing, colours) read from the
  Figma frames.

| Frame | What it shows |
|---|---|
| 00 Foundations | Colours, type, buttons, form controls, badges, alerts, stepper rows, other components |
| A1.1–A1.4 | Publish: first run, setup checklist, secure storage unavailable, engine not connected |
| A2.1–A2.5 | Publish: ready (superseded by the two-column "option B" in the app), site picker open, confirm, confirm with users replaced, blocked states |
| A3.1–A3.3 | Publishing: steps on this computer, steps on the server with the log open, cancel confirm |
| A4.1–A4.4 | Result: published, failed (server unreachable), failed (secret can't be read), cancelled |
| A5.1–A5.4 | Studio sites: list, path not found, empty, loading |
| A6.1–A6.8 | Plesk targets: list, testing, add dialog, filled from connection string, field errors, edit, remove, empty |
| A7.1–A7.5 | History: list, no target picked, roll back dialog, rolling back, rolled back |
| A8.1–A8.3 | Dark mode: publishing, targets, published |

Where the app and a frame differ, the app is the newer decision unless an
issue says otherwise. The Publish "ready" screen is the known case: the app
uses a route card and a right-hand action rail instead of frame A2.1.

When the Figma file changes, export the changed frames here in the same pull
request.
