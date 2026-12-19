# web/AGENTS.md

The Shipcove website: a Next.js 16 front end (`src/`) with WordPress as a
headless CMS (`wordpress/`). Read the root `AGENTS.md` first. This file adds
the rules for `web/`.

## What lives where

| Path | What it is |
|---|---|
| `src/app/` | Routes: `/`, `/download`, `/about`, `/contact`, `/privacy`, the 404 page, `/api/revalidate` (change webhook), `/api/preview` (draft preview), `sitemap.xml`, `robots.txt`, `llms.txt`, share images |
| `src/app/design.css` | The approved design's CSS, ported as-is. Class names match the design files |
| `src/app/motion.css`, `src/app/template.tsx`, `src/components/Motion.tsx` | Motion: hero entrance, scroll reveals, page transitions, hover effects, light parallax |
| `src/components/` | Page sections. `home/visuals.tsx` and `mockups.tsx` are the coded product pictures |
| `src/content/` | The content model (`types.ts`), the approved copy (`defaults.ts`) and the saved fallback |
| `src/lib/wordpress/` | REST client, field-by-field merge over the defaults, queries, cache tags |
| `src/lib/` | Env checks, GitHub releases, contact form, signatures, metadata, JSON-LD |
| `wordpress/shipcove-site/` | The Shipcove Site plugin: content types, SCF field groups (`scf-json/`), REST routes, webhook, preview, headless redirect, CF7 glue |
| `wordpress/docker/` | Local WordPress (Docker) and its setup script |
| `wordpress/seed/` | The approved copy as `content.json` and the WP-CLI script that loads it |
| `tests/unit/` | Vitest, including contract tests between the site and WordPress |
| `tests/e2e/` | Playwright: pages, menu, form, accessibility, and live refresh with WordPress |

## Rules

- **The design is approved.** Don't change how a page looks unless the owner asks.
  Layout, visuals and styles stay in code; WordPress holds words, lists, links,
  images and SEO fields. Compare with the artboards at 1440, 834 and 390 px after any visual change.
- **Never trust WordPress data.** Everything goes through `mergeWithDefaults` (wrong
  types fall back to the approved copy, unsafe links are dropped). HTML from WordPress
  is shown only after `cleanHtml` (sanitize-html allow-list). WordPress stores
  visual keys, never markup or scripts.
- **Secrets only in environment settings.** Never commit a secret, the CMS address or
  a real email address. `src/lib/env.ts` is `server-only`; don't import it from client code.
- **No third-party scripts or trackers.** The Privacy page promises none, and the CSP in
  `next.config.ts` blocks them. Adding one means changing the Privacy page too.
- **Change a field on both sides.** A new or renamed field needs: `src/content/types.ts`,
  `defaults.ts`, the SCF JSON in `wordpress/shipcove-site/scf-json/`, and `npm run seed:export`.
  `tests/unit/contract.test.ts` fails until they agree. You can also build the field in
  wp-admin (local Docker); SCF writes the JSON file for you.
- **Signatures:** webhook and preview links are HMAC-SHA256 over `"<timestamp>.<payload>"`.
  The PHP and TypeScript sides share a test vector (`tests/unit/signature.test.ts`,
  `wordpress/tests/run.php`). Change both together.
- **Motion only animates toward the design.** Every effect ends on the approved page,
  so a settled page still matches its artboard. Keep it in CSS (`motion.css`) where you
  can, animate only opacity, transform, translate, scale and filter, and put it inside
  `prefers-reduced-motion: no-preference`. Content must stay visible without JavaScript:
  only `Motion.tsx` hides a block, and only one below the fold that it will reveal.
  `tests/e2e/motion.spec.ts` checks this in Chrome, Firefox and Safari.
- **No dependency upgrades of the desktop app.** `web/` has its own `package.json` and lockfile.

## Commands

```bash
cd web
npm ci
npm run dev                  # http://localhost:3000, approved copy unless .env.local points to WordPress
npm run lint && npm run typecheck && npm test
npm run build                # static pages; works without WordPress
npm run e2e                  # Playwright against the build (npx playwright install first)
php wordpress/tests/run.php  # plugin unit tests

bash wordpress/docker/start.sh   # local WordPress + Mailpit, writes .env.local
E2E_WORDPRESS=1 npm run e2e      # adds contact form and live refresh checks (run `set -a; . ./.env.local; set +a` first)
npm run seed:export              # after changing src/content/defaults.ts
WORDPRESS_URL=… npm run fallback:refresh   # save current WordPress content as the fallback
```

## Secrets and rotation

| Vercel variable | wp-config.php constant | Purpose |
|---|---|---|
| `REVALIDATE_SECRET` | `SHIPCOVE_SITE_REVALIDATE_SECRET` | Signs change notifications |
| `PREVIEW_SECRET` | `SHIPCOVE_SITE_PREVIEW_SECRET` | Signs preview links |
| `CONTACT_FORWARD_SECRET` | `SHIPCOVE_SITE_FORWARD_SECRET` | Lets CF7 trust the visitor IP header |
| `WORDPRESS_PREVIEW_APP_PASSWORD` | (an application password of the preview user) | Reads drafts for preview |

To rotate one: make a new value (`openssl rand -hex 32`), set it on both sides, redeploy
on Vercel. Notifications sent in between fail and are retried by WordPress.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
