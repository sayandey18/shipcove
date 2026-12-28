# web/AGENTS.md

The Shipcove website: a Next.js 16 front end (`src/`) with WordPress as a
headless CMS (the plugin in `wordpress/shipcove-site/`). Read the root `AGENTS.md` first. This file adds
the rules for `web/`.

## What lives where

| Path | What it is |
|---|---|
| `src/app/` | Routes: `/`, `/download`, `/about`, `/contact`, `/privacy`, the 404 page, `/api/revalidate` (change webhook), `/api/preview` (draft preview), `sitemap.xml`, `robots.txt`, `llms.txt`, share images |
| `src/app/design.css` | The approved design's CSS, ported as-is. Class names match the design files |
| `src/app/motion.css`, `src/app/template.tsx`, `src/components/Motion.tsx` | Motion: hero entrance, scroll reveals, page transitions, hover effects, light parallax |
| `src/components/` | Page sections. `home/visuals.tsx` and `mockups.tsx` are the coded product pictures |
| `src/content/` | The content model (`types.ts`), the approved copy (`defaults.ts`), the saved release (`release.ts`) and the seed builder (`seed.ts`) |
| `src/lib/wordpress/` | REST client, field-by-field merge over the defaults, queries, cache tags |
| `src/lib/` | Env checks, GitHub releases, contact form, signatures, metadata, JSON-LD |
| `wordpress/shipcove-site/` | The Shipcove Site plugin, and the only thing in `wordpress/`: content types, SCF field groups (`scf-json/`, kept in step with the database by the plugin), REST routes, webhook, preview, headless redirect, CF7 glue, and `wp shipcove-site seed` with the approved copy in `seed/content.json` |
| `docker/` | Local WordPress (Docker) and its setup script |
| `tests/unit/` | Vitest, including contract tests between the site and WordPress |
| `tests/plugin/` | Plain-PHP tests of the plugin |
| `tests/e2e/` | Playwright: pages, menu, form, accessibility, motion, and live refresh with WordPress. shared code lives in `helpers/` (`helpers/settle.ts`), never named `*.spec.ts` |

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
  `tests/unit/contract.test.ts` fails until they agree. Easiest: build the field in
  wp-admin (local Docker); SCF writes the JSON file for you. If you edit a JSON file by
  hand, raise its `modified` time so installs pick it up.
- **Signatures:** webhook and preview links are HMAC-SHA256 over `"<timestamp>.<payload>"`.
  The PHP and TypeScript sides share a test vector (`tests/unit/signature.test.ts`,
  `tests/plugin/run.php`). Change both together.
- **Motion only animates toward the design.** Every effect ends on the approved page,
  so a settled page still matches its artboard. Keep it in CSS (`motion.css`) where you
  can, animate only opacity, transform, translate, scale and filter, and put it inside
  `prefers-reduced-motion: no-preference`. Content must stay visible without JavaScript:
  only `Motion.tsx` hides a block, and only one below the fold that it will reveal.
  `tests/e2e/motion.spec.ts` checks this in Chrome, Firefox and Safari.
- **When WordPress is down,** the build, `next dev` and draft preview use the approved
  copy; a live site re-rendering a page keeps its last good version instead
  (`src/lib/live-page.ts`). GitHub falls back to the saved release in `release.ts`.
- **Lint is ESLint 10 with `eslint-config-next`.** Next supports ESLint 10, but three plugins it bundles (`eslint-plugin-import`, `-jsx-a11y`, `-react`) do not list it in their peer ranges yet; `overrides` in `package.json` points them at the project's ESLint so installs stay quiet. Remove each entry once that plugin lists ESLint 10. ESLint 10 needs Node 22.13 or later; `web/` targets Node 24 (`engines`).
- **No dependency upgrades of the desktop app.** `web/` has its own `package.json` and lockfile.

## Commands

```bash
cd web
npm ci
npm run dev                  # http://localhost:3000, approved copy unless .env.local points to WordPress
npm run lint && npm run typecheck && npm test
npm run build                # static pages; works without WordPress
npm run e2e                  # Playwright against the build (npx playwright install first)
php tests/plugin/run.php     # plugin unit tests

bash docker/start.sh             # local WordPress + Mailpit, writes .env.local
E2E_WORDPRESS=1 npm run e2e      # adds contact form and live refresh checks (run `set -a; . ./.env.local; set +a` first)
npm run seed:export              # after changing src/content/defaults.ts (updates the plugin's seed/content.json)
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
