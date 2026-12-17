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
| A6.1–A6.8 | Target hosts ("Plesk targets" in the Figma frames): list, testing, add dialog, filled from connection string, field errors, edit, remove, empty |
| A7.1–A7.5 | History: list, no target picked, roll back dialog, rolling back, rolled back |
| A8.1–A8.3 | Dark mode: publishing, targets, published |
| P1.1–P1.3 | Receiver plugin, Settings → WPShip: healthy, a server check fails; the Plugins list row |
| P2.1–P2.4 | Receiver plugin access keys: new key created, revoke confirm, key revoked, no keys yet |
| P3.1–P3.5 | Receiver plugin maintenance mode and history: on (admin banner), turned off, visitor holding page (desktop and mobile), no deployments yet |

Where the app and a frame differ, the app is the newer decision unless an
issue says otherwise. The Publish "ready" screen is the known case: the app
uses a route card and a right-hand action rail instead of frame A2.1.

The plugin page (P frames, exported 2026-12-17) is built in
`plugin/wpship-receiver/includes/class-admin.php` with `assets/admin.css` and
`assets/admin.js`. Where it differs from the frames on purpose:

- The connection string keeps its real `wpship1.` format; the frame shows a
  placeholder `wpship://connect?...` link.
- The server checks count is the real number of checks (six), not "10 of 10".
- Text uses WordPress admin's system fonts, not Inter.
- States the frames don't draw: a small dialog to name a new key, the data
  folder check failing, every job status (running, uploading, failed,
  cancelled), "That key was already revoked.", and plain forms when
  JavaScript is off.
- The maintenance banner also says that the site leaves maintenance mode by
  itself after 30 minutes at most.

When the Figma file changes, export the changed frames here in the same pull
request.
