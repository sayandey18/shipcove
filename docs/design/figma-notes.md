# Measured values from Figma

Read from the Figma frames on 2026-12-16. The app's tokens in
`app/src/renderer/styles.css` are the source of truth; these notes explain
the sizes behind them.

## Tokens in the Foundations frame

- Light: background `#F7F8FA`, surface `#FFFFFF`, surface-2 `#F2F4F7`, border
  `#E4E7EC`, text `#0B1220`, secondary `#475467`, muted `#98A2B3` (labels use
  `#667085`), primary `#4F46E5`, hover `#4338CA`, tint `#EEF2FF`, success
  `#12B76A`/`#E7F8F0`, warning `#F79009`/`#FEF4E6`, danger `#F04438`/`#FEECEB`,
  info `#0BA5EC`/`#E7F6FD` (the app uses `#F0F9FF` for the info tint).
- Dark: background `#0B0D12`, surface `#12151C`, surface-2 `#1A1E27`, border
  `#262B36`, text `#F2F4F7`, secondary `#A4ACB9`, primary `#818CF8`.
- Type (Inter): Display 30/36 semibold, H1 24/32 semibold, H2 18/26 semibold,
  Body 14/20, Small 13/18, Caption 12/16 medium, Mono 12/18.

## Shell (frame A3.1)

- Title bar: surface, 40 px high, 12 px left padding; 16 px logo (indigo,
  radius 4, white up arrow 12 px); "WPShip" 12/16 medium; window controls
  46 × 40 each with 14 px icons; bottom border.
- Sidebar: surface, 240 px wide, padding 24 top, 20 bottom, 16 sides, right
  border. Identity: 32 px logo (radius 8, arrow 20 px), 10 px gap; name 15/20
  semibold, subtitle 12/16 medium secondary; 28 px gap to the nav.
- Nav items: 40 px high, 208 px wide, 12 px left padding, 10 px gap, radius 8,
  20 px icons. Inactive 14/20 medium secondary. Active: tint background,
  primary text semibold, 3 × 24 px indicator at the left (radius 2). A 6 px
  indigo dot with a 12 px pulsing halo marks a running job.
- Sidebar footer: divider, 12 px gap; engine status dot 8 px green with 12/16
  medium secondary text; version row 28 px high; theme switch 52 × 26 on
  surface-2 (radius 13) with a 22 px selected knob and 14 px sun/moon icons.
- Workspace: canvas background, 32 px top and side padding, content 880 px wide.

## Run view (frames A3.1–A3.2)

- Header card: surface, border, radius 8, 48 px high, 12 px padding and gap.
  28 px glyph (radius 6, tint background, rocket 17 px). Title 14 semibold
  "Publishing X → " with the URL in primary. Running badge: tint, radius 6,
  8 × 3 padding, 6 px dot, 12/16 medium primary-ink. Right side "Started 8:02
  AM · 0:41 elapsed" 13/18 secondary, then Cancel (secondary button, 36 px
  high, 14 px padding, radius 8).
- Progress card: radius 12, padding 24 × 20, gap 12. Percentage 36/44
  semibold with "%" in `#667085`. "CURRENT STEP" 12/16 medium `#667085`; step
  text 14/20 semibold primary-ink; "2 of 11 steps complete" 12/16 medium
  secondary. Track 6 px high on surface-2, radius 4, primary fill.
- Stepper: phase heading 20 px high, 12/16 semibold `#667085`, letter spacing
  0.48, uppercase. Rows at least 32 px high, 8 px padding and gap, radius 6;
  label column 266 px at 13/18; detail 13/18 secondary. Done: 14 px green
  check on success tint, label semibold. Running: row on tint, label and detail
  in primary-ink, indigo dot marker. Pending: 16 px hollow grey circle, label
  regular secondary.
- Activity log drawer: radius 12, 48 px header, 14 px padding; chevron,
  terminal icon, "Activity log" 14 semibold, line count chip (surface-2,
  radius 5); right side "Show details" with a 30 × 16 switch, then 28 px icon
  buttons for search and copy. Expanded, it becomes the dark terminal panel.
