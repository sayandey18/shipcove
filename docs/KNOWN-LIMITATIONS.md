# Known limitations

This list is kept honest: it says what has and hasn't been tested, not what
should work in theory. It is updated with each release.

## Testing coverage

- **Plesk itself has not been tested.** The end-to-end suite runs against a
  Plesk-like stack (nginx TLS proxy in front of Apache + PHP 8.2, MySQL 8.0,
  shared-hosting PHP limits) in Docker on Linux. Real Plesk differences that
  are not covered: Plesk's ModSecurity rule sets, PHP-FPM process limits,
  per-subscription disk quotas, MariaDB instead of MySQL, and the `private`
  folder layout used for backups.
- **WordPress Studio itself has not been run in tests.** Studio is a desktop
  app; CI cannot drive it. The suite builds a site with the same layout and
  the same official SQLite Database Integration plugin that Studio uses
  (versions v2.2.23 and v3.2.1). Studio releases that change their site layout
  or bundle a different SQLite plugin version may need engine updates.
- **The deploy path is tested end to end on Linux only.** The Windows build
  is compiled, packaged and launched in CI (the app starts and stays up), and
  the engine's unit tests run on Windows, but a full publish from Windows to a
  server has not been run automatically.
- Tested with WordPress 7.2 on both sides. PHP 7.4/8.1/8.3 for the plugin's
  syntax and unit tests; the end-to-end target runs PHP 8.2.

## Product limits

- **Publishing replaces production.** Content created on production after the
  last publish (orders, comments, form entries, new users) is overwritten. There
  is no merge or selective sync.
- **Users come from Studio by default** (see Setup, *Users and passwords*).
- **Multisite is not supported.**
- WordPress core files and `wp-config.php` on production are not updated;
  update WordPress core on production separately (Plesk WordPress Toolkit).
- Data that stores URLs in base64 or other encodings is not rewritten (the
  plugin logs how many serialized values it could not parse).
- Only `wp-content/{themes,plugins,mu-plugins,uploads,languages,fonts}` are
  deployed. Other folders in `wp-content` are skipped.
- Backups are on the same server as the site and only the 3 most recent are
  kept. Keep Plesk's own backups as well.
- The app must stay open during a publish; the server does no work in the background.

## Distribution

- **The Windows installer is not code-signed.** Windows SmartScreen warns on
  first run. Signing needs a code-signing certificate, which is a purchase and
  was not made.
- No automatic updates; install new versions over the old one.
- Only a 64-bit Windows installer is built. No macOS or Linux packages.
