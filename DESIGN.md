# DESIGN.md

The design system and UI rules for the WPShip desktop app (`app/`). Read this
before changing anything a user sees. The code is the source of truth for
values; this file explains them and says how to use them.

- Tokens: `app/src/renderer/styles.css`
- Components: `app/src/renderer/components/ui.tsx`
- Shell: `app/src/renderer/App.tsx`
- Screens: `app/src/renderer/screens/`
- Run view (progress, steps, log, result): `app/src/renderer/components/RunPanel.tsx`
- Design reference: [`docs/design/`](docs/design/) (PNG exports of every
  Figma frame, plus measured values)

## Principles

1. **One job per screen.** Publish is the main action. Everything else (sites,
   targets, history) supports it.
2. **Safe by default, and say so.** Production is backed up first and can be
   rolled back. Say this near every action that replaces production.
3. **Plain words.** The user is not a developer. Name things by what they
   mean ("Upload to the server", "Switch production over"), never by internal names.
   WPShip works with any host, so never name a hosting control panel (Plesk,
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
| `canvas` | `#f7f8fa` | `#0b0d12` | App background, workspace |
| `surface` | `#ffffff` | `#12151c` | Cards, sidebar, title bar, dialogs |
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
| `text-h1` | 24 / 32 | semibold | Page title (`PageHeader`) |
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
- Radius: `rounded-md` badges and code chips, `rounded-lg` buttons, inputs and
  nav items, `rounded-xl` cards, alerts and menus, `rounded-2xl` dialogs,
  `rounded-full` dots, avatars and round empty-state tiles.
- Shadows: `shadow-card` on cards, `shadow-pop` on menus, dialogs, tooltips and
  toasts. Nothing else gets a shadow.
- Motion: `animate-halo` (running dot), `animate-toast`, `animate-pop` (menus,
  dialogs), `animate-shimmer` (skeletons). All motion is turned off under
  `prefers-reduced-motion`.

### Theme

Light and dark are both first-class. `theme.ts` stores the choice in
`localStorage` (`wpship.theme`), puts `.dark` on `<html>`, falls back to the
system setting, and tells the main process so the title bar matches. Dark
styles use the `dark:` variant (`@custom-variant dark`). Check every change in
both themes.

## Logo

The WPShip logo is a sailboat whose two sails meet in a point like an up
arrow: a site setting off from your computer to the live server. It sits on a
rounded indigo tile.

- Master: [`brand/wpship-logo.svg`](brand/wpship-logo.svg) (512 × 512 tile,
  gradient `#6366f1` → `#4338ca`, white sails and hull, the left sail at 78 %).
  [`brand/wpship-mark.svg`](brand/wpship-mark.svg) is the boat alone in
  `currentColor`, for one-colour uses.
- The logo keeps its own colours in light and dark; it is the one place where
  fixed brand colours are allowed. Do not recolour, outline, stretch or add
  effects to it.
- Sizes in use: 16 px (title strip), 32 px (sidebar), 36 px (plugin admin page),
  the Windows icon (16–256 px in `installer/resources/icon.ico`) and the window
  icon (`app/src/renderer/public/icon.png`).
- In the app use `<Logo size={…} />` from `App.tsx`; it loads
  `app/src/renderer/assets/wpship-logo.svg` as a file (the CSP allows images
  from the app itself). The plugin draws the same shapes inline
  (`WPShip_Admin::logo()`).
- To change it, edit the master and run `python3 brand/build-icons.py`, which
  redraws every size from the vector and copies the SVG into the app. Update
  the inline copy in `class-admin.php` by hand (and bump the plugin).

## Layout shell

- Window 1280 × 800 by default, minimum 960 × 640. Hidden native title bar with
  a 40 px custom strip (`app-drag`; anything clickable inside it needs
  `app-no-drag`).
- **Sidebar** 240 px (`w-60`), `bg-surface`, right border. The 32 px WPShip
  logo (see [Logo](#logo)), "WPShip" and "Studio → Live site". Nav items
  are 40 px high, 20 px icons, `rounded-lg`: Publish (Rocket), Studio sites
  (Folder), Target hosts (Server), History (Clock). Active item:
  `bg-primary-tint text-primary-ink` plus a 3 px indigo bar on the left. A
  pulsing dot on History means a run is in progress. Footer: engine status
  pill, "Version x.y.z" and a Sun/Moon theme switch.
- **Workspace** `bg-canvas`, content column `max-w-[944px]` with `px-8 pt-8 pb-10`.
  An engine banner sits above the screen when the engine is not connected.
- **Toasts** bottom right, auto-dismiss after 6 s, good or bad tone.

## Components

Always build from `components/ui.tsx`. Add a variant there rather than styling
a one-off element in a screen.

| Component | Notes |
|---|---|
| `Button` | Variants `primary`, `secondary`, `danger`, `ghost`, `link`; sizes `sm` (32 px), `md` (36 px), `lg` (48 px, the hero "Publish to live site"). All sizes use `text-body` (14 px) except `sm` (`text-small`); `lg` is taller, not bigger text. `busy` shows a spinner and disables. Optional leading `icon`. One primary button per view. |
| `IconButton` | Icon-only; `label` is required and becomes `aria-label` and the tooltip. |
| `Card` | `rounded-xl border-line bg-surface shadow-card`. The basic container. |
| `PageHeader` | Page `h1`, a one-sentence description (max 880 px), optional actions on the right. Every screen starts with one. |
| `IconTile` | Rounded square icon in a tone (`neutral`, `good`, `bad`, `warn`, `info`, `primary`). |
| `Badge` | 24 px pill, optional dot, optional outline. Status words in lower case ("connected", "completed"). |
| `CodeChip` | Monospace error or ID chip, danger or neutral. |
| `Alert` | Banner with icon, title, body, optional `code` and actions. `danger` is announced as an alert, the others as status. |
| `ErrorBox` | `Alert` built from an `AppErrorPayload` (message, hint, code). Use it for every error from the main process. |
| `Callout` | Lighter inline note inside a card or dialog. |
| `EmptyState` | Primary icon tile (round, or `square`), title, one sentence, one action. |
| `Skeleton` | Shimmer placeholder. Match the shape of the real row. |
| `Field` | Label, input (40 px, `rounded-lg`), help text, error with icon. Sets `aria-invalid` and `aria-describedby`. `mono` for keys and paths. |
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

The Figma frames for each are in `docs/design/screens/` (names in brackets).

### Publish

- **First run / setup** [A1.1, A1.2]: a "Get set up" checklist (install the
  plugin, add a target, pick a site) with a hero button. Secure storage missing
  [A1.3] and engine not connected [A1.4] are blocking alerts with the fix.
- **Ready** (built as "option B", which replaced the single-column A2.1 frame):
  two columns at ≥ 1100 px window width, one below that.
  - Left: the **route card**, "From · Studio site on this computer" → "To ·
    Target host", each with a `Change` picker, database and WordPress/PHP
    badges, "Sent over HTTPS" between them; then **Before you publish**, a
    checklist of engine, saved key, connection test, plugin version and
    version comparison, with "Test again".
  - Right (300 px): the **action rail**. A status tile: "Not ready yet" (warning) when
    something must be fixed, otherwise "Ready to publish" with "Everything
    checks out" (success) or a note that the connection is untested or its
    last test failed (info), the sentence "<site> will
    replace the live site at <host>", the full-width `lg` primary button
    "Publish to live site", three safety lines (backed up first, can roll back,
    users kept), and the last publish with a link to History.
- **Blocked** [A2.5]: the button stays visible but disabled, and the status
  tile says the one thing to fix with a button for it.
- **Confirm** [A2.3, A2.4]: a dialog naming the site and target, the "keep
  production's users" switch, and a danger callout when users will be
  replaced. The confirm button says what will happen ("Publish now",
  "Publish and replace users").

### Publishing, result, cancel [A3.1–A3.3, A4.1–A4.4]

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
  themes, filters (All, Warnings, Errors), "Show details", search, copy, and
  "Follow" to stick to the newest line.
- Result: success, failed (with "What to do", the step it stopped at and the
  error code), or cancelled, each with the next action. Cancel always asks for
  confirmation first [A3.3].

### Studio sites [A5.1–A5.4]

List of detected sites with path (mono, truncated with a `title`), database
badge and WordPress/PHP versions; "Add a site folder" for sites Studio does not
list; path-not-found warning per row; empty and loading (skeleton rows) states.

### Target hosts [A6.1–A6.8]

List of targets with connection badge and last check, "Test", and a menu with
Edit and Remove. First-time tip to install the plugin, with "Save plugin ZIP…".
Add/Edit dialog: paste the connection string first ("Paste the connection
string"), which fills Name, Production URL, Key ID and Shared secret; field
errors under each field [A6.5]. Remove asks for confirmation [A6.7].

### History [A7.1–A7.5]

Target picker, then a list of jobs with status badge, time, job ID (copyable)
and "Roll back" on completed jobs whose backup still exists. Rolling back uses
the same confirm dialog and run view as publishing, with "Roll back production?"
and "Roll back now".

### Dark mode [A8.1–A8.3]

Same layouts with the dark tokens. The log panel looks the same in both themes.

## States

Every view that loads or acts handles all of these:

| State | Pattern |
|---|---|
| Loading | `Skeleton` rows shaped like the real content. Buttons that act show `busy`. |
| Empty | `EmptyState` with one sentence and one primary action ("Add your first target"). |
| Error | `ErrorBox` with the message, a hint that says what to do, and the error code in a `CodeChip`. Put it where the action was, not in a toast. |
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

- Nav buttons: "Publish", "Studio sites", "Target hosts", "History" (exact).
- "Publish to live site"; `/^Publish (now|and replace users)$/`; "Roll back",
  "Roll back now".
- `/^Add (your first )?target$/`, group "Paste the connection string",
  "Filled from connection string", labels "Name", "Production URL", "Key ID",
  "Shared secret", "Save target", "Give this target a name."
- `/^(Change|Choose) Studio site$/`, `/^(Change|Choose) target host$/`, History picker
  `/^(Target host: |Select a target host$)/`, picker
  options named `<name> (<production URL>)`.
- The secure-storage warning text "operating system's secure storage isn't available".

Anchor regexes with `^…$`: an earlier driver matched "Plesk targets" (now
"Target hosts") when it looked for "Plesk target".

## Security constraints on the UI

- The renderer runs under a strict CSP (`app/src/renderer/index.html`): no inline scripts,
  no remote fonts, images or styles, no `eval`. Vite is set to never inline
  assets (`assetsInlineLimit: 0`).
- The renderer talks only to `window.wpship`. Links open through the main
  process, which allows only `https:` URLs.
- Secrets are entered once and never displayed again (`SecretField`, `hasSecret`).

## Changing the design

1. Start from this file and the frames in `docs/design/screens/`. Measured
   values from Figma are in `docs/design/figma-notes.md`.
2. Change tokens only in `styles.css`, components only in `ui.tsx`, and keep
   screens built from those.
3. Build and run the smoke test; it saves a screenshot of every screen to
   `app/screenshots/`. Compare light and dark, and the narrow layout (960 px).
4. Put before/after screenshots in the PR description.
5. The Figma file lives in the owner's Figma account, which has a limited
   plan. Work from the exported frames here and avoid Figma API calls unless
   the owner asks for a design change in Figma itself. If you do update Figma,
   export the changed frames into `docs/design/screens/` in the same PR.

The WordPress plugin's own admin page (`plugin/wpship-receiver/includes/class-admin.php`)
uses plain WordPress admin styles and has not been redesigned to match the app.
