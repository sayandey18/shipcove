# Shipcove Site: the WordPress plugin behind the Shipcove website

This WordPress only stores content. Visitors never see it: every front-end
address redirects to the website. Editors work in wp-admin.

## What editors change where

| In wp-admin | Changes on the website |
|---|---|
| **Pages → Home, Download, About, Contact, Privacy** | The text of each page: hero, section headings, lists, search title and description, share image. Each page also has repeaters for its cards: feature tiles, setup steps and security items (Home), app builds (Download), promises (About), ways to reach us (Contact), storage cards (Privacy). Drag rows to reorder; the title shows when a row is collapsed; “Visual or slot” picks its coded picture. The Privacy page's text is the page content: each Heading 2 starts a numbered section and a table of contents entry |
| **FAQs** | “Questions, answered” on Home |
| **People** | Maintainers on About |
| **Global** | Site name, announcement pill, GitHub links, contact and privacy emails, the trademark notice in the footer, the contact form |
| **Appearance → Menus** | Header menu (“Primary”) and footer columns (“Secondary, top items are column titles”: top items are column titles; their own link isn't shown). Link to pages, not to #sections |
| **Contact → Contact forms** | The form's rules, messages and where emails go (Mail tab). Keep the field names and the topic list as they are |

Saving sends a signed notification to the website; the page updates within
seconds. **Settings → Shipcove Site** shows whether that's set up and the last
50 notifications. **Preview** opens the page on the website with unpublished changes.

Versions and download files are not in WordPress: they come from GitHub releases.

## Updating an older WordPress

Cards used to be a **Cards** post type placed with **Placements**. They are now
repeaters on each page. After updating the plugin, copy the old cards into the
new repeaters (and remove the old posts) with WP-CLI:

```bash
wp shipcove-site migrate-cards --dry-run   # report what would be copied and removed
wp shipcove-site migrate-cards             # copy, then delete the old cards and placements
```

It copies published cards into each repeater in their current order. Running it
again does not duplicate rows, and it won't overwrite a repeater that already has
rows unless you pass `--force`. Drafts, and cards with no placement or several
placements, are reported and not copied.

Field groups live in this plugin's `scf-json/` folder and stay in step with the
database on their own: a group saved in wp-admin is written there, and a group
that is new or newer in the folder is imported the next time an administrator
opens wp-admin. There's no Sync step to remember.

## Local WordPress (Docker)

```bash
cd web
bash docker/start.sh        # first run: installs everything and writes web/.env.local
bash docker/stop.sh         # stop (add --reset to delete the local database)
```

WordPress 7.2 on PHP 8.3 with MariaDB 11, Secure Custom Fields, Contact Form 7,
the Shipcove Site plugin and the approved content. Mailpit catches emails at
http://localhost:8025. Offline? Put unpacked `secure-custom-fields` and
`contact-form-7` folders in a directory and run `SHIPCOVE_LOCAL_PLUGINS=/that/dir bash docker/start.sh`.

## Moving to Rocket.net

Keep the WordPress address out of the repository: it goes in Vercel's settings only.

1. **Versions:** in the Rocket.net dashboard set PHP 8.3 or newer (Advanced); WordPress 7.1 or newer.
2. **Plugins:** install Secure Custom Fields and Contact Form 7 from the plugin directory;
   upload `shipcove-site/` as a ZIP (`cd web/wordpress && zip -r shipcove-site.zip shipcove-site`) and activate it.
3. **wp-config.php** (Rocket.net file manager or SFTP):
   ```php
   define( 'SHIPCOVE_SITE_FRONTEND_URL', 'https://<website address>' );
   define( 'SHIPCOVE_SITE_REVALIDATE_SECRET', '<same as REVALIDATE_SECRET on Vercel>' );
   define( 'SHIPCOVE_SITE_PREVIEW_SECRET', '<same as PREVIEW_SECRET>' );
   define( 'SHIPCOVE_SITE_FORWARD_SECRET', '<same as CONTACT_FORWARD_SECRET>' );
   define( 'DISALLOW_FILE_EDIT', true );
   ```
4. **Content:** move the local site (Rocket.net's migration plugin, or export and import), or load the
   approved copy with WP-CLI: `wp shipcove-site seed` (safe to run again; it updates in place).
5. **Editors:** one account each, with two-factor sign-in (for example the Two Factor plugin).
   Create the `preview` user (Editor role) and an application password for it
   (Users → Profile); put both in Vercel as `WORDPRESS_PREVIEW_USER` and `WORDPRESS_PREVIEW_APP_PASSWORD`.
6. **Contact form:** set the contact email in Global, check the form's Mail tab, and
   make sure Rocket.net sends mail (SMTP plugin or Rocket.net's mail service). Send a test from the website.
7. **Edge cache and firewall:** from a Vercel preview, read `<cms>/wp-json/shipcove-site/v1/settings`.
   It must answer 200 with `Cache-Control: no-store` (the plugin sends it) and no `cf-cache-status: HIT`.
   If Rocket.net's firewall answers 403, ask their support to allow `/wp-json/shipcove-site/*`,
   `/wp-json/wp/v2/pages` and `/wp-json/contact-form-7/*` rather than turning protection off.
8. **Backups:** turn on daily backups and try one restore.
9. **Check:** Settings → Shipcove Site → “Send a test notification” shows “Delivered (200)”.
