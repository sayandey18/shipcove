# Shipcove website

The public website for Shipcove: five pages (Home, Download, About, Contact,
Privacy) built in **Next.js 16** from the approved design, with **WordPress**
as a headless CMS for the words, lists, links, images and SEO fields.

- **Front end:** Next.js App Router, React 19, TypeScript, Tailwind 4 (tokens only; the
  approved CSS is in `src/app/design.css`), self-hosted Inter and JetBrains Mono. Hosted on Vercel.
- **CMS:** WordPress 7.1+ on PHP 8.3+, Secure Custom Fields, Contact Form 7 and the
  Shipcove Site plugin (`wordpress/shipcove-site/`). Hosted on Rocket.net.
- **Downloads:** version, files, sizes and checksums come from the newest GitHub release.
- **Contact form:** posted from the website's server to Contact Form 7, which checks
  it for spam and emails it. The website keeps no copy.

The integration follows the patterns of [next-wp](https://github.com/9d8dev/next-wp)
(REST client with a graceful fallback, cache tags, a revalidation webhook, a
headless redirect, Docker WordPress) with the changes listed in `AGENTS.md`.

## Run it

```bash
cd web
npm ci
npm run dev
```

Without WordPress the site shows the approved copy. To work with content:

```bash
bash docker/start.sh             # needs Docker; WordPress at http://localhost:8890/wp-admin (admin / admin)
npm run dev                      # now reads WordPress; edits show within seconds
```

Emails sent by the local WordPress (contact messages) appear in Mailpit at
http://localhost:8025.

See [`wordpress/shipcove-site/README.md`](wordpress/shipcove-site/README.md) for the content editors' guide
and the move to Rocket.net, and [`AGENTS.md`](AGENTS.md) for the rules and commands.

## Deploy

- **Vercel:** project root `web/`, framework Next.js. Set the variables from
  `.env.example` for Production and Preview (`SITE_INDEXABLE=true` on Production only).
  `vercel.json` skips builds when a push doesn't touch `web/`.
- **WordPress:** follow the checklist in `wordpress/shipcove-site/README.md`.
