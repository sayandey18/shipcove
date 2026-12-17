# Known limitations

This list is kept honest: it says what has and hasn't been tested, not what
should work in theory. It is updated with each release.

## Testing coverage

- **Real hosting control panels are not part of the automated tests.** The
  owner has published with WPShip to a real Plesk server, and nothing in
  WPShip depends on Plesk: the plugin needs only WordPress, PHP and HTTPS, so
  cPanel and other panels work the same way. The end-to-end suite runs against a
  Plesk-like stack (nginx TLS proxy in front of Apache + PHP 8.2, MySQL 8.0,
  shared-hosting PHP limits) in Docker on Linux. Real Plesk differences that
  are not covered: ModSecurity rule sets (Plesk, cPanel), PHP-FPM process limits,
  per-subscription disk quotas, and the `private` folder layout used for
  backups. Both MySQL 8.0 and MariaDB 10.11 are tested as the production
  database.
- **WordPress Studio itself has not been run in tests.** Studio is a desktop
  app; CI cannot drive it. The suite builds a site with the same layout and
  the same official SQLite Database Integration plugin that Studio uses
  (versions v2.2.23 and v3.2.1, both deployed successfully; the engine
  converts the database itself, Studio's CLI is not needed). Studio releases that change their site layout
  or bundle a different SQLite plugin version may need engine updates.
- **The deploy path is tested end to end on Linux only.** The full publish and
  rollback is tested both through the engine and by pressing the desktop app's
  own buttons, but on Linux. The Windows build is compiled, installed, launched
  and uninstalled in CI, and the engine's and app's unit tests run on Windows,
  but a full publish from Windows to a server has not been run automatically.
- Tested with WordPress 7.2 on both sides. PHP 7.4/8.1/8.3 for the plugin's
  syntax and unit tests; the end-to-end target runs PHP 8.2.

## Product limits

- **Publishing replaces production.** Content created on production after the
  last publish (orders, comments, form entries, new users) is overwritten. There
  is no merge or selective sync.
- **Production keeps its own users by default.** With *Keep production's user
  accounts* on, posts keep the author IDs they have in Studio, so those authors
  must already exist on production; otherwise those posts end up without an
  author. With it off, production's users and passwords are replaced by
  Studio's.
- **Multisite is not supported.**
- WordPress core files and `wp-config.php` on production are not updated;
  update WordPress core on production separately (for example with WordPress
  Toolkit in Plesk or cPanel).
- Data that stores URLs in base64 or other encodings is not rewritten (the
  plugin logs how many serialized values it could not parse).
- Only `wp-content/{themes,plugins,mu-plugins,uploads,languages,fonts}` are
  deployed. Other folders in `wp-content` are skipped.
- Backups are on the same server as the site and only the 3 most recent are
  kept. Keep your host's own backups as well.
- **WordPress in a subfolder of its domain** (`https://example.com/projects/site`)
  is covered by the plugin's unit tests, not by a full publish in the
  end-to-end suite. New installs keep their backups in the domain's `private`
  folder, one folder per site. A site that already had plugin 1.0.0 keeps the
  data folder 1.0.0 chose (usually a protected `wp-content/wpship-data-…`
  folder), except a `private` folder inside the document root shared with
  neighbouring sites: that one is left behind on upgrade, so backups made
  before the upgrade can no longer be rolled back to from the app.
- The app must stay open during a publish; the server does no work in the background.
- During the few seconds of the swap, visitors see a maintenance page, but
  administrators (users who can manage options) do not: they can keep using the
  site and wp-admin, so they may briefly see it half-updated. This is what lets
  them turn maintenance mode off under Settings → WPShip if a publish is
  interrupted. A logged-out request to wp-admin is sent to the login page.

## Distribution

- **The Windows installer is not code-signed.** Windows SmartScreen warns on
  first run ("Windows protected your PC", then **More info → Run anyway**).
  Signing needs a code-signing certificate, which is a purchase and was not
  made. The options and costs, and how to switch signing on in the build, are
  in [CODE-SIGNING.md](CODE-SIGNING.md).
- No automatic updates; install new versions over the old one.
- Only a 64-bit Windows installer is built. No macOS or Linux packages.
