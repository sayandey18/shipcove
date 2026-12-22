# DESIGN.md

The design system and UI rules for the Shipcove desktop app (`app/`). Read this
before changing anything a user sees. The code is the source of truth for
values; this file explains them and says how to use them.

- Tokens: `app/src/renderer/styles.css`
- Components: `app/src/renderer/components/ui.tsx`
- Shell: `app/src/renderer/App.tsx`
- Screens: `app/src/renderer/screens/`
- Run view (progress, steps, log, result): `app/src/renderer/components/RunPanel.tsx`
- Design reference: [`docs/design/studio-frame/`](docs/design/studio-frame/)
  (screenshots of the current app and plugin page)

## Principles

1. **One job per screen.** Publish is the main action. Everything else (sites,
   targets, history) supports it.
2. **Safe by default, and say so.** Production is backed up first and can be
   rolled back. Say this near every action that replaces production.
3. **Plain words.** The user is not a developer. Name things by what they
   mean ("Upload to the server", "Switch production over"), never by internal names.
   Shipcove works with any host, so never name a hosting control panel (Plesk,
   cPanel) in the app: say "target host", "live site" or "the server".
4. **Always show the way forward.** Every blocked, empty or failed state says
   what to do next and offers the button to do it.
5. **Quiet until it matters.** Neutral surfaces and one indigo accent. Colour
   is for state (success, warning, danger, info), not decoration.

## Tokens

Tailwind v4 is configured in CSS, not in a `tailwind.config.js`. Colours are
CSS variables on `:root` and `.dark`, mapped to utilities in `@theme inline`.
Use the utility names (`bg-surface`, `text-ink-2`, `border-line`,
`bg-primary-tint`, `text-danger-ink` …). **Never hard-code a hex value in a
component**, and never use Tailwind's default palette (`gray-500`, `blue-600`).

### Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#f7f8fa` | `#0b0d12` | Inset areas inside the content frame, such as the folder drop zone |
| `surface` | `#ffffff` | `#12151c` | The content frame, cards, dialogs |
| `surface-2` | `#f2f4f7` | `#1a1e27` | Wells, key-value panels, hover, disabled |
| `line` | `#e4e7ec` | `#262b36` | Borders and dividers |
| `ink` | `#0b1220` | `#f2f4f7` | Main text |
| `ink-2` | `#475467` | `#a4acb9` | Secondary text, descriptions |
| `ink-3` | `#667085` | `#8a93a3` | Labels, captions, uppercase headings |
| `ink-4` | `#98a2b3` | `#667085` | Placeholders, disabled text, pending markers |
| `primary` | `#4f46e5` | `#818cf8` | Primary buttons, active nav, links, focus ring |
| `primary-hover` | `#4338ca` | `#a5b4fc` | Primary hover |
| `primary-ink` | `#4338ca` | `#a5b4fc` | Text on `primary-tint` |
| `primary-tint` | `#eef2ff` | `#23264a` | Active nav, running step row, info badges |
| `on-primary` | `#ffffff` | `#0b0d12` | Text on `primary` |
| `success` / `-tint` / `-ink` / `-line` | `#12b76a` `#e7f8f0` `#067647` `#75e0a7` | `#32d583` `#0f2f25` `#6ce9a6` `#1f6b4a` | Connected, done, completed |
| `warning` / … | `#f79009` `#fef4e6` `#93370d` `#fcd9a8` | `#fdb022` `#33230c` `#fec84b` `#6b4a12` | Needs attention, will replace data |
| `danger` / `-hover` / … | `#f04438` `#d92d20` `#feeceb` `#b42318` `#f9b4ae` | `#f97066` `#fda29b` `#3a1715` `#fda29b` `#7a2a24` | Failed, destructive |
| `info` / … | `#0ba5ec` `#f0f9ff` `#026aa2` `#b9e6fe` | `#36bffa` `#0b2535` `#7cd4fd` `#164863` | Neutral information, running |
| `terminal` / `terminal-line` | `#0b0d12` / `#262b36` | `#07090d` / `#262b36` | Activity log panel (dark in both themes) |
| `tooltip` | `#1d2433` | `#2b3140` | Tooltip background |
| `scrim` | `rgb(16 24 40 / .45)` | `rgb(0 0 0 / .6)` | Behind dialogs |
| `chrome` / `chrome-2` / `chrome-line` | `#1e1e1e` `#2f2f2f` `#3a3a3a` | `#08090c` `#1d2029` `#22262e` | The dark frame (title strip and sidebar), its hover and selected rows, its dividers. Dark in both themes, as in WordPress Studio |
| `chrome-ink` / `chrome-ink-2` | `#f0f0f0` `#a7aaad` | `#f2f4f7` `#a4acb9` | Text on the frame |

Each state colour has four roles: the strong colour (icons, dots, fills), `-tint`
(background), `-ink` (text on the tint, passes contrast) and `-line` (border).
Use them together: `border-danger-line bg-danger-tint text-danger-ink`.

### Type

Fonts: **Inter Variable** for UI, **JetBrains Mono Variable** for paths, IDs,
codes and the log. Both are bundled (`@fontsource-variable/*`), never loaded
from the web.

| Utility | Size / line | Weight in use | Use |
|---|---|---|---|
| `text-display` | 30 / 36 | semibold | Big moments (result headline) |
| `text-h1` | 24 / 32 | semibold | Big headings outside the frame header (`PageHeader` uses `text-h2`) |
| `text-h2` | 18 / 26 | semibold | Card and section titles, dialog titles |
| `text-body` | 14 / 20 | regular, medium for labels, semibold for emphasis | Default text |
| `text-small` | 13 / 18 | regular | Secondary lines, step details, small buttons |
| `text-caption` | 12 / 16 | medium | Badges, captions, uppercase phase headings |
| mono | 11–12 / 16–18 | regular | `font-mono` for paths, job IDs, error codes, log lines |

Uppercase is used only for small `text-caption` section labels ("CURRENT STEP",
"ON THE SERVER"), in `text-ink-3`.

### Spacing, radius, elevation

- Spacing follows Tailwind's 4 px scale. Common values: page padding `px-8 pt-8
  pb-10`; card padding `p-5`/`p-6`; gaps `gap-2`/`gap-3` inside rows,
  `space-y-4` between cards.
- Radius: `rounded-md` badges, code chips, site avatars and sidebar rows,
  `rounded-lg` buttons, inputs, cards, alerts, menus and the content frame,
  `rounded-xl` dialogs, `rounded-full` dots and round empty-state tiles.
- Shadows: cards are flat (`shadow-card` is `none`; borders separate them).
  `shadow-pop` on menus, dialogs, tooltips and toasts. Nothing else gets a
  shadow.
- Motion: `animate-halo` (running dot), `animate-toast`, `animate-pop` (menus,
  dialogs), `animate-shimmer` (skeletons). All motion is turned off under
  `prefers-reduced-motion`.

### Theme

Light and dark are both first-class. The choice is System, Light or Dark
(Settings › General, or the three-way switch in the sidebar). The main process
saves it in `settings.json`; `theme.ts` keeps a copy in `localStorage`
(`shipcove.theme`) so the first paint is already right, puts `.dark` on
`<html>`, follows the operating system while the choice is System, and tells
the main process so the title bar matches. Inside a dark page, `.theme-light`
on an element brings back the light tokens for its children (the theme
previews on Settings use it). Dark
styles use the `dark:` variant (`@custom-variant dark`). Check every change in
both themes.

## Logo

The Shipcove logo is a sailboat whose two sails meet in a point like an up
arrow: a site setting off from your computer to the live server. It sits on a
rounded indigo tile.

- Master: [`brand/shipcove-logo.svg`](brand/shipcove-logo.svg) (512 × 512 tile,
  gradient `#6366f1` → `#4338ca`, white sails and hull, the left sail at 78 %).
  [`brand/shipcove-mark.svg`](brand/shipcove-mark.svg) is the boat alone in
  `currentColor`, for one-colour uses.
- The logo keeps its own colours in light and dark; it is the one place where
  fixed brand colours are allowed. Do not recolour, outline, stretch or add
  effects to it.
- Sizes in use: 16 px (title strip), 32 px (sidebar and the plugin admin page's header),
  the Windows icon (16–256 px in `installer/resources/icon.ico`) and the window
  icon (`app/src/renderer/public/icon.png`).
- In the app use `<Logo size={…} />` from `App.tsx`; it loads
  `app/src/renderer/assets/shipcove-logo.svg` as a file (the CSP allows images
  from the app itself). The plugin draws the same shapes inline
  (`Shipcove_Admin::logo()`).
- To change it, edit the master and run `python3 brand/build-icons.py`, which
  redraws every size from the vector and copies the SVG into the app. Update
  the inline copy in `class-admin.php` by hand (and bump the plugin).

## Layout shell

The shell follows WordPress Studio, so the two apps feel like one tool: a
dark frame with the content inset in a light panel ("Studio frame", concept A
of the December 2026 redesign).

- Window 1280 × 800 by default, minimum 960 × 640. Hidden native title bar with
  a 40 px custom strip in `bg-chrome` (`app-drag`; anything clickable inside it
  needs `app-no-drag`). `main.ts` paints the native title bar buttons in the
  same colour (`TITLE_BAR`); a unit test keeps the two in step.
- **Sidebar** 240 px (`w-60`), `bg-chrome`, no border. Top: the 32 px Shipcove
  logo (see [Logo](#logo)), "Shipcove" and "Studio → Live site". Then
  **Studio sites**: a small heading with a `+` button ("Add a site folder",
  opens the folder picker) and one row per site: a two-letter avatar
  (`SiteAvatar`), the name, and "SQLite · WordPress x.y" or "Publishing…" with
  a pulsing dot while it publishes. The selected row is `bg-chrome-2`.
  Clicking a site selects it and opens Publish. While a publish or rollback
  runs, the chosen site can't change: the other rows are greyed out
  (`opacity-50`, `aria-disabled`, title "You can switch sites when the publish
  finishes"), that line also shows under the list, and the Studio sites screen
  disables the other rows' "Publish…" buttons and every "Remove". The store
  refuses the change too (`canChooseSite`), so no other path can switch it. Bottom: **Target hosts** (Server
  icon, count on the right; its accessible name is exactly "Target hosts")
  and **Settings** (gear icon), then the engine status, "Version x.y.z" and
  the System/Light/Dark theme switch (Monitor, Sun and Moon icons). While an
  update is available, downloading or ready, a small button under them says
  so ("Update available: 0.7.0") and opens Settings › Updates.
- **Content frame**: `bg-surface`, `rounded-lg`, inset 8 px from the right and
  bottom edges of the window. Its header shows the chosen site (44 px avatar,
  name, path in mono, WordPress and PHP versions), or "Choose a Studio site"
  / "Get started" when none is chosen, and the tabs **Publish**, **History**
  and **Studio sites** (buttons with `aria-current="page"`, a 2 px indigo bar
  under the active one, a pulsing dot on History after a run). Target hosts is
  opened from the sidebar; no tab is active there. On **Settings** the header
  shows a gear tile, "Settings" and its own tabs **General**, **Updates** and
  **About** instead (a dot on Updates when an update is waiting); choosing a
  site in the sidebar goes back to Publish.
- Below the header the screen scrolls: content column `max-w-[1080px]`,
  `px-7 pt-6 pb-10`. Each screen still starts with its `PageHeader`, whose
  title is `text-h2` now that the frame header carries the site. An engine
  banner sits above the screen when the engine is not connected.
- **Toasts** bottom right, auto-dismiss after 6 s, good or bad tone.

## Components

Always build from `components/ui.tsx`. Add a variant there rather than styling
a one-off element in a screen.

| Component | Notes |
|---|---|
| `Button` | Variants `primary`, `secondary`, `danger`, `ghost`, `link`; sizes `sm` (32 px), `md` (36 px), `lg` (48 px, the hero "Publish to live site"). All sizes use `text-body` (14 px) except `sm` (`text-small`); `lg` is taller, not bigger text. `busy` shows a spinner and disables. Optional leading `icon`. One primary button per view. |
| `IconButton` | Icon-only; `label` is required and becomes `aria-label` and the tooltip. |
| `Card` | `rounded-lg border-line bg-surface`, flat. The basic container. |
| `PageHeader` | Page `h1` at `text-h2` size, a one-sentence description (max 880 px), optional actions on the right. Every screen starts with one. |
| `SiteAvatar` | Two letters of the site's name on a coloured square (`site-avatar.ts` picks the letters and a steady colour; warning colour when the database is unknown). Sidebar 28 px, frame header 44 px, Studio sites list 32 px. |
| `IconTile` | Rounded square icon in a tone (`neutral`, `good`, `bad`, `warn`, `info`, `primary`). |
| `Badge` | 24 px pill, optional dot, optional outline. Status words in lower case ("connected", "completed"). |
| `CodeChip` | Monospace error or ID chip, danger or neutral. |
| `Alert` | Banner with icon, title, body, optional `code` and actions. `danger` is announced as an alert, the others as status. |
| `ErrorBox` | `Alert` built from an `AppErrorPayload` (message, hint, code). Use it for every error from the main process. Codes listed in `shared/troubleshooting.ts` also get "How to fix this" (`FixLink`), opening their section of `docs/TROUBLESHOOTING.md`. |
| `Callout` | Lighter inline note inside a card or dialog. |
| `EmptyState` | Primary icon tile (round, or `square`), title, one sentence, one action. |
| `Skeleton` | Shimmer placeholder. Match the shape of the real row. |
| `Field` | Label, input (40 px, `rounded-lg`), help text, error with icon. Sets `aria-invalid` and `aria-describedby`. `mono` for keys and paths. |
| `TextArea` | Multi-line `Field`: label, help, error, `mono` for rules and paths. Used for the "Don't publish" list. |
| `SecretField` | `Field` with show/hide. Secrets are never shown again after saving. |
| `Switch` | `role="switch"`, `sm` or `md`. |
| `CopyField` | Read-only value with a Copy button that confirms "Copied". |
| `Tooltip` | On hover and focus, `role="tooltip"`. Never the only place for essential information. |
| `Modal` | `role="dialog"`, `aria-modal`, focus trap, Escape closes, focus returns to the opener. Optional icon tile in the header, footer with actions on the right (cancel left of confirm). Default width 560 px. |
| `KeyValue` | Two-column `dl` on `surface-2`, for job and target details. |
| `PickMenu` | Listbox popover with arrow-key support and `aria-selected`; used for the site and target pickers. |

Icons come from `lucide-react` only, usually 16 px in text, 20 px in nav, and
are `aria-hidden` when they sit next to text.

## Screen patterns

Screenshots of the main screens are in `docs/design/studio-frame/`. The
smoke test saves the rest (see [Changing the design](#changing-the-design)).

### Publish

- **First run / setup**: a "Get set up" checklist (install the plugin, add a
  target, pick a site) with a hero button. Secure storage missing and engine
  not connected are blocking alerts with the fix.
- **Ready**: two columns at ≥ 1100 px window width, one below that.
  - Left: the **route card**, "From · Studio site on this computer" → "To ·
    Target host", each with a `Change` picker, database and WordPress/PHP
    badges, "Sent over HTTPS" between them; then **Before you publish**, a
    checklist of engine, saved key, connection test, plugin version,
    version comparison and the server's free disk space at the last test, with
    "Test again". A Receiver plugin older than the one
    the app bundles (`BUNDLED_RECEIVER_VERSION`) is a note, not a failure, with
    "Save plugin ZIP" and the steps to replace it. Free space under 1 GB, or
    hidden by the host, is a note too; the publish dialog warns when it is
    under three times what the preview says the publish sends.
  - Right (300 px): the **action rail**. A status tile: "Not ready yet" (warning) when
    something must be fixed, otherwise "Ready to publish" with "Everything
    checks out" (success) or a note that the connection is untested or its
    last test failed (info), the sentence "<site> will
    replace the live site at <host>", the full-width `lg` primary button
    "Publish to live site", three safety lines (backed up first, can roll back,
    users kept), and the last publish with a link to History.
- **Blocked**: the button stays visible but disabled, and the status
  tile says the one thing to fix with a button for it.
- **Confirm**: a dialog naming the site and target, then **What to publish**
  (`PublishScopePicker`): a radio group of three tiles, "Everything" (Files and
  database), "Files only" (Themes, plugins, uploads) and "Database only" (Posts,
  pages, settings), Everything chosen each time the dialog opens and never
  remembered. "Files only" is disabled with a note when the last test saw a
  Receiver older than 1.3.0. Files only hides the users switch and the keep
  switches (they are about the database). Then the "keep
  production's users" switch, then **What will be published**
  (`PublishPreview`): worked out on this computer as the dialog opens
  (skeleton while it loads), it gives the number of files, their size before
  compression and the number of database tables, the size per wp-content
  folder, any left-out item worth a warning (a link outside the site) in
  warning ink, and "Show what is left out (n)", which lists the rest grouped by
  reason. If it can't be worked out it shows an `ErrorBox`, but never blocks
  the publish. Then **Also keep from the live site** (`KeepLiveData`): one
  small switch per kind of live data the site has tables for (Comments,
  WooCommerce orders, Form entries), all off by default, each with a one-line
  help text. Orders are disabled while users are replaced, with the reason
  under the switch; with a Receiver older than 1.2.0 the switches are replaced
  by a note naming the version needed. When anything is kept, an info callout
  says so ("Production keeps its own comments"). Then a danger callout when
  users will be replaced, and a warning callout saying what is replaced (one
  wording each for everything, files only and database only). The confirm
  button says what will happen ("Publish now", "Publish and replace users",
  "Publish files now", "Publish database now", "Publish database and replace
  users"). The preview's summary names only what the choice sends. A files-only
  run plans no database step, and History marks such jobs "(files only)" or
  "(database only)" after "Publish" or "Rollback".

### Publishing, result, cancel

The run takes over the screen (`RunPanel`):

- Header card: "Publishing <site> → <url>", running badge, start time and
  elapsed time, Cancel (secondary).
- Progress card: big percentage, "CURRENT STEP" and its text in `primary-ink`,
  "n of m steps complete", 6 px progress track, then the stepper grouped by
  phase: **On this computer** (Export the Studio site, Build and check the
  package), **Transfer** (Upload to the server), **On the server** (Server checks …
  Clean up). Step labels come from `STEP_LABELS` in `state/run.ts`.
- Step markers: done = green check on `success-tint`; running = indigo dot and
  the row on `primary-tint`; failed = red cross; skipped = dash; pending =
  hollow grey circle.
- Activity log: a collapsible panel, dark `terminal` background in both
  themes, filters (All, Warnings, Errors), "Show details", search, copy, save
  to a file ("Save the log to a file", a native save dialog), and "Follow" to
  stick to the newest line.
- Result: success, failed (with "What to do", the step it stopped at and the
  error code), or cancelled, each with the next action. Cancel always asks for
  confirmation first.

### Studio sites

List of detected sites with path (mono, truncated with a `title`), database
badge and WordPress/PHP versions; "Add a site folder" for sites Studio does not
list; path-not-found warning per row; empty and loading (skeleton rows) states.

Each row has **Don't publish…** (ghost), which opens a dialog "Don't publish
from <site>" (`ExcludeRulesDialog`): three one-line examples, then a mono
`TextArea` labelled "Don't publish" with one rule per line (relative to
wp-content, gitignore syntax). A rule that can't be used shows its line and
why under the box and disables "Save list". The confirm dialog's **What will
be published** then says how many items the list leaves out and which whole
folders the live site keeps (`keptLiveFolders`).

**Pull from live…** (ghost, before "Don't publish…") opens `PullDialog`, "Pull
the live site into <site>" with the `Download` icon: a **From** select labelled
"Live site to pull from", the switch "Bring the live site's media" (on by
default), a warning callout that says what is replaced and that a copy is kept,
and a danger button **Replace the Studio site**. When an earlier pull can be
undone, a line names it with an "Undo that pull" text button. While the pull
runs the same dialog lists its six steps (check, export, download, unpack, keep
a copy, import) with a spinner on the running one and bytes for the download,
and a **Stop** button; at the end a success callout, **Undo pull** and
**Close**. The button is disabled with a reason (`title`) on non-SQLite sites
and while another run is going. A pull never shows in History or the Publish
screen's run panel.

### Target hosts

List of targets with connection badge and last check, "Test", and a menu with
Edit and Remove. First-time tip to install the plugin, with "Save plugin ZIP…".
A target whose last test saw an older Receiver plugin gets a warning `Alert`
in its card ("Receiver plugin x on this site is out of date") with "Save plugin
ZIP…" and the WordPress steps to replace it.
Add/Edit dialog: paste the connection string first ("Paste the connection
string"), which fills Name, Production URL, Key ID and Shared secret; field
errors under each field. Remove asks for confirmation.

### History

Target picker, then a list of jobs with status badge, time, job ID (copyable)
and "Roll back" on completed jobs whose backup still exists. Rolling back uses
the same confirm dialog and run view as publishing, with "Roll back production?"
and "Roll back now".

A job that hasn't ended (uploading, uploaded, ready, applying) blocks every new
publish and rollback on that site, so its row shows "Resume" (once the upload
is complete) and "Cancel job" (before it starts applying) instead of "Roll
back", and a warning `Callout` above the list says why. Each opens a confirm
dialog ("Finish this publish?" with "Resume now"; "Cancel this publish?" with
"Keep it" and "Cancel job"). A resumed job runs in the same inline run view as a
rollback, titled "Finishing the publish on …", with only the server steps. It
never claims "Nothing changed on the live site", because the switch-over may
have started before the app closed. The Publish screen's "Last publish" line
says when a job is unfinished and points to History.

### Settings

Opened from the sidebar. Three tabs, each starting with its `PageHeader`:

- **General**: cards of setting rows (32 px neutral `IconTile`, label, one
  line of help, `Switch` on the right; the switch's accessible name is the
  row's label). Appearance has the theme picker: a `radiogroup` of three
  cards (System, Light, Dark) with a small picture of the app in that theme;
  arrow keys move the choice. A setting this copy can't offer (start at
  sign-in in a development build) is shown disabled with the reason in its
  help line. Changes save at once; a failed save puts the switch back and
  shows a toast. **Your work** also has **Send only the files that changed**
  (on by default), whose help line says the live site checks every file it
  reuses and that Shipcove sends everything when one differs.
- **Updates**: a status card, then an "Update settings" card (automatic
  checks, test releases, how this copy installs updates). The status card has
  one state at a time: idle, checking (spinner), up to date (success), no
  release found (neutral), available (primary, release notes as plain text in
  a `surface-2` well, **Later** and **Download update**), downloading (big
  percentage, 6 px progress bar, size, speed, time left, **Cancel download**),
  ready (success, **Restart to install**, or **Restart and install** with a
  confirm dialog for the `.deb`, which asks for a password), restart waiting
  for a publish (warning, button disabled, **View progress**), error (danger,
  hint, `CodeChip`, **Try again**), and "can't be installed from here"
  (warning, **Open download page**). A found update also shows a toast with
  **View** when the user is elsewhere.
- **About**: the logo at 64 px, version and status badge, a one-paragraph
  description, a `surface-2` list of version details with **Copy version
  details**, a card of links (repository, documentation, report a problem,
  release notes; each opens in the browser) and the license card with the
  copyright line.

### Dark mode

Same layouts with the dark tokens. The log panel looks the same in both themes.

## States

Every view that loads or acts handles all of these:

| State | Pattern |
|---|---|
| Loading | `Skeleton` rows shaped like the real content. Buttons that act show `busy`. |
| Empty | `EmptyState` with one sentence and one primary action ("Add your first target"). |
| Error | `ErrorBox` with the message, a hint that says what to do, "How to fix this" when the guide has a section for the code, and the error code in a `CodeChip`. Put it where the action was, not in a toast. |
| Success | A short `Alert` or toast for small actions; the result view for publish and rollback. |
| Blocked | Keep the main action visible but disabled, and say why next to it with the button that fixes it. |
| Running | Halo dot in the nav, running badge, live progress. Other screens stay usable and show "View progress". |

## Writing (copy)

- Write for someone who is not technical. Short sentences, everyday words,
  sentence case for everything (titles, buttons, labels).
- Buttons start with a verb and say exactly what happens: "Publish to live site",
  "Add target", "Roll back now", "Save plugin ZIP…" (an ellipsis means a
  file or folder picker opens next). Avoid "OK", "Submit", "Yes".
- Name things the way the user sees them: "Studio site", "target host",
  "production", "live site", "History". Do not show internal words like
  "job", "chunk", "nonce", "HMAC" outside the log and error codes.
- Errors say what happened, then what to do. Titles start with "Couldn't …"
  ("Couldn't load saved targets", "Couldn't start the rollback") and the hint
  gives the fix. Never blame the user.
- Say what is safe: "Production is backed up first. You can roll back from History."
- Destructive or irreversible things are spelled out in the confirm dialog,
  with the danger tone.
- Times use the user's locale (`format.ts`). Sizes use `formatBytes`.
- No exclamation marks, no emoji.

## Accessibility

- Every control has an accessible name: visible text, a `<label>`, or
  `aria-label` (always for `IconButton`).
- Focus is always visible: `focus-visible:outline-2 outline-primary
  outline-offset-2`. Never remove an outline without replacing it.
- Everything works from the keyboard: Tab order follows the layout, menus use
  arrow keys, dialogs trap focus and close with Escape.
- Use the right roles: `dialog`, `switch`, `listbox`/`option`, `tooltip`,
  `progressbar` (with a label), `alert` for errors, `status` for other updates.
- Text uses the `-ink` tokens on tinted backgrounds so it passes WCAG AA
  contrast in both themes. Do not put `ink-4` on anything a user must read.
- Colour is never the only signal: badges have text, step markers have shapes
  and `aria-label`s.
- Respect reduced motion (already handled in `styles.css`).

## Names the tests depend on

`app/scripts/smoke.mjs` and `e2e/lib/app-driver.mjs` find controls by role and
accessible name. If you change any of these, update both files in the same PR:

- Nav buttons: "Publish", "Studio sites", "History" (frame tabs) and "Target hosts" (sidebar), exact. Each must stay a `button` and appear once.
- "Publish to live site"; `/^Publish (now|and replace users|files now|database now|database and replace users)$/`;
  the radios "Everything", "Files only" and "Database only"; "Roll back",
  "Roll back now"; on an unfinished job in History, "Resume", "Resume now" and
  "Cancel job" (row button and dialog button).
- On Studio sites, "Don't publish…" (row button), the dialog's box "Don't
  publish" and "Save list".
- On Studio sites, "Pull from live…" (row button); in its dialog the select
  "Live site to pull from", the switch "Bring the live site's media",
  "Replace the Studio site", "Undo pull", "Undo that pull", "Close", and the
  text "The Studio site is back as it was before the pull."
- `/^Add (your first )?target$/`, group "Paste the connection string",
  "Filled from connection string", labels "Name", "Production URL", "Key ID",
  "Shared secret", "Save target", "Give this target a name."
- `/^(Change|Choose) Studio site$/`, `/^(Change|Choose) target host$/`, History picker
  `/^(Target host: |Select a target host$)/`, picker
  options named `<name> (<production URL>)`.
- The secure-storage warning text "operating system's secure storage isn't available".
- Sidebar "Settings" and "System theme", "Light theme", "Dark theme"; Settings
  tabs "General", "Updates", "About"; switch "Ask before removing things";
  theme radio "System"; "GNU General Public License v2.0 or later" on About.

Anchor regexes with `^…$`: an earlier driver matched "Plesk targets" (now
"Target hosts") when it looked for "Plesk target".

## Security constraints on the UI

- The renderer runs under a strict CSP (`app/src/renderer/index.html`): no inline scripts,
  no remote fonts, images or styles, no `eval`. Vite is set to never inline
  assets (`assetsInlineLimit: 0`).
- The renderer talks only to `window.shipcove`. Links open through the main
  process, which allows only `https:` URLs.
- Secrets are entered once and never displayed again (`SecretField`, `hasSecret`).

## Changing the design

1. Start from this file and the screenshots in `docs/design/studio-frame/`.
   The code is the source of truth for every value.
2. Change tokens only in `styles.css`, components only in `ui.tsx`, and keep
   screens built from those.
3. Build and run the smoke test; it saves a screenshot of every screen to
   `app/screenshots/`. Compare light and dark, and the narrow layout (960 px).
4. Put before/after screenshots in the PR description.
5. When a change alters what a picture in `docs/design/studio-frame/` shows,
   replace that picture in the same PR, with made-up data only.

## Plugin admin page and visitor page

The plugin's Settings › Shipcove page (`plugin/shipcove-receiver/includes/class-admin.php`,
`assets/admin.css`) follows the same Studio frame direction, translated into
wp-admin:

- A white header band, centred like WordPress's Site Health screen: the logo
  at 32 px, "Shipcove Receiver" at 23 px regular, the status badge ("Ready to
  receive deployments" or "N problems to fix"), and four tabs: Status, Access
  keys, Maintenance and Deployments. The tabs are plain links
  (`?page=shipcove-receiver&tab=keys`), so the page works without JavaScript.
  The current tab has a 3 px indigo underline; a small warning dot marks
  Status when a check fails and Maintenance while maintenance mode is on.
- Below it, one centred column (860 px) of sections: a 16 px semibold title,
  a one-line lead in grey, then flat white panels with a 1 px `#dcdcde`
  border and 4 px corners, rows split by `#f0f0f1`. No shadows.
- Buttons keep WordPress's own blue so the page feels part of wp-admin.
  Indigo is only for the logo and the current tab.
- Fonts are the brand fonts, Inter for text and JetBrains Mono for keys, paths
  and IDs, bundled in `assets/fonts/` (never loaded from the web).
- After copying, a button with words reads "Copied" and keeps its colour; an
  icon button turns green with a "Copied" bubble above it.
- The maintenance banner with "Turn off maintenance mode now" shows above
  every tab while maintenance mode is on. The end-to-end suite looks for that
  button and for "Maintenance mode turned off." after pressing it.

The page visitors see during a deployment (`mu/shipcove-guard.php`) is a plain
white page (`#1e1e1e` in dark mode) with "We are updating this site." and one
line under it. It carries no logo or credit line (WordPress.org does not allow
one on public pages unless the owner turns it on). It is self-contained: no
WordPress functions, fonts or files. Tests look for the exact sentence
"We are updating this site."
