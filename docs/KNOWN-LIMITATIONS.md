# Known limitations

This list is kept honest: it says what has and hasn't been tested, not what
should work in theory. It is updated with each release.

## Testing coverage

- **Real hosting control panels are not part of the automated tests.** The
  owner has published with Shipcove by hand to Plesk, cPanel and Rocket.net
  hosting (before files-only and database-only publishing, sending only changed
  files, the Don't publish list and pulling were added). Nothing in Shipcove
  depends on Plesk: the plugin needs only WordPress, PHP and HTTPS, so
  cPanel and other panels work the same way. The end-to-end suite runs against a
  Plesk-like stack (nginx TLS proxy in front of Apache + PHP 8.2, MySQL 8.0,
  shared-hosting PHP limits) in Docker on Linux. Real Plesk differences that
  are not covered: ModSecurity rule sets (Plesk, cPanel), PHP-FPM process limits,
  per-subscription disk quotas, and the `private` folder layout used for
  backups. Both MySQL 8.0 and MariaDB 10.11 are tested as the production
  database.
- **WordPress Studio itself has not been run in automated tests.** The owner
  has published from a real Studio site by hand. Studio is a desktop app; CI
  cannot drive it. The suite builds a site with the same layout and
  the same official SQLite Database Integration plugin that Studio uses
  (versions v2.2.23 and v3.2.1, both deployed successfully; the engine
  converts the database itself, Studio's CLI is not needed). Studio releases that change their site layout
  or bundle a different SQLite plugin version may need engine updates.
- **The deploy path is tested end to end on Linux only.** The full publish and
  rollback is tested both through the engine and by pressing the desktop app's
  own buttons, but on Linux. The Windows build is compiled, installed, launched
  and uninstalled in CI, and the engine's and app's unit tests run on Windows,
  but a full publish from Windows to a server has not been run automatically.
  The Linux `.deb` and AppImage are built, launched (engine wired, keyring
  working, a Studio site in `~/Studio` found) and the `.deb` installed and
  removed in CI on Ubuntu 24.04. The app-driven publish runs from the app's
  development build on Linux, not from the packaged `.deb` or AppImage.
- **Pulling into Studio is tested by hand on Windows with a real Studio site,
  using a development build:** a normal pull, **Undo pull**, **Stop** during the
  import, **Quit** from the tray during the import, and closing the window during
  the import. A failed import was not forced by hand. CI can't run Studio, so the
  automated end-to-end suite imports the same file through the same SQLite
  Database Integration plugin with a small stand-in for the `studio import`
  command. Everything before the import (the export on the live server, the
  download, the checks, the copy kept for Undo, the file swap) and Undo itself
  run for real, through the engine and by pressing the app's buttons.
- **A pull leaves an extra Studio checkpoint.** Before `studio import` changes
  the site, WordPress Studio saves its own "Before import" checkpoint (unless
  automatic checkpoints are off). That checkpoint snapshots the site after
  Shipcove has already swapped the live files in, so it is not a clean copy of
  the Studio site before the pull — use Shipcove's own Undo pull for that.
- **The pull's database import is not timed out.** Once `studio import` has
  started, Shipcove never cuts it off (killing the command would leave PHP
  still writing to the SQLite database). A hung import runs until it exits on
  its own; Stop and Quit wait for it to finish and then put the Studio site
  back, rather than abandoning it.
- **Linux packages are tested on Ubuntu 24.04 only.** Other distributions
  (Fedora, Arch, Debian) have not been tried. WordPress Studio's own Linux
  build (a `.deb` only, since mid-2026) has not been run in tests either; the
  engine reads its site list and finds its command-line tool where that
  `.deb` puts them.
- **Keeping live data is tested end to end with comments only.** The
  end-to-end suite keeps a visitor's comment through a publish and rolls it
  back. WooCommerce orders and form entries (Gravity Forms, Formidable,
  WPForms) are tested only against tables shaped like theirs in the plugin's
  MySQL tests, not with those plugins installed.
- Tested with WordPress 7.2 on both sides. PHP 7.4/8.1/8.3 for the plugin's
  syntax and unit tests; the end-to-end target runs PHP 8.2.

## Product limits

- **Publishing replaces production.** Content created on production after the
  last publish is overwritten, unless you keep it: production's users are kept
  by default, and comments, WooCommerce orders and form entries (Gravity Forms,
  Formidable, WPForms) can be kept per publish under *Also keep from the live
  site*. Kept data stays exactly as it is on production; it is never merged
  with Studio's. Anything else made on production (posts, pages, products,
  settings, other plugins' tables) is replaced. There is no row-by-row merge.
- **Kept data can point at things that are no longer there.** A kept comment on
  a post that only existed on production, or a kept order for a product that is
  not in Studio, stays in the database but WordPress won't show it with any
  post or product. If the Studio site has a different post with the same ID,
  the comment shows with that post instead. The publish log warns with a count
  in each case. Posts are matched by ID, so keep comments when the Studio site
  started as a copy of the live site.
  WooCommerce orders can be kept only with High-Performance Order Storage on
  and compatibility sync off, and only while production keeps its users;
  otherwise the publish is refused before anything changes. Only the
  WooCommerce, Gravity Forms, Formidable and WPForms table names Shipcove
  knows are kept; add-ons that store order or entry data in tables of their
  own are replaced.
- **Production keeps its own users by default.** With *Keep production's user
  accounts* on, posts keep the author IDs they have in Studio, so those authors
  must already exist on production; otherwise those posts end up without an
  author. With it off, production's users and passwords are replaced by
  Studio's.
- **Files only and database only don't check that the two halves fit.** A
  files-only publish leaves the live database as it is, so a new plugin arrives
  switched off and a theme setting made in Studio doesn't come along. A
  database-only publish can switch on a plugin or theme the live site doesn't
  have (WordPress turns it off again) and can point at images that were only
  uploaded in Studio. Publish everything when both changed.
- **Sending only changed files works from one computer at a time.** Shipcove
  remembers what its own last publish put on each live site. A publish from a
  second computer, or after a rollback, sends every file once. The server still
  needs room for a full copy of each folder it replaces, because unchanged
  files are copied, not linked, so the backup stays exactly what was live.
- **Pulling replaces the whole Studio site's content.** Its database, themes and
  plugins (and uploads, when chosen) become the live site's; there is no
  merge, and only the last pull can be undone. It works only with Studio's
  SQLite sites, and the live site needs free disk space for one archive of
  its database and `wp-content` (without uploads, if they are left out).
  Content that the live site keeps outside the database and the deployed
  `wp-content` folders (for example files in other `wp-content` folders) is not
  copied.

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
  data folder 1.0.0 chose (usually a protected `wp-content/shipcove-data-…`
  folder), except a `private` folder inside the document root shared with
  neighbouring sites: that one is left behind on upgrade, so backups made
  before the upgrade can no longer be rolled back to from the app.
- The app must stay open during a publish; the server does no work in the background.
- During the few seconds of the swap, visitors see a maintenance page, but
  administrators (users who can manage options) do not: they can keep using the
  site and wp-admin, so they may briefly see it half-updated. This is what lets
  them turn maintenance mode off under Settings → Shipcove if a publish is
  interrupted. A logged-out request to wp-admin is sent to the login page.

## Distribution

- **The Windows installer is not code-signed.** Windows SmartScreen warns on
  first run ("Windows protected your PC", then **More info → Run anyway**).
  Signing needs a code-signing certificate, which is a purchase and was not
  made. The options and costs, and how to switch signing on in the build, are
  in [CODE-SIGNING.md](CODE-SIGNING.md).
- **Automatic updates** (Settings → Updates) work for copies installed from
  the Windows installer, the `.deb` or the AppImage, starting with the first
  release that has them; older versions must be updated by hand once. A `.deb`
  update asks for your password. Other Linux package formats, a development
  build and an unpacked AppImage can't update themselves. The update files
  (`latest.yml`, `latest-linux.yml`) are not signed: their integrity rests on
  HTTPS to GitHub and their SHA-512 checksums. A full update (download,
  restart, install) can only be tested between two published releases, so it
  has not been run on Windows yet; on Linux the AppImage path was tried
  against a local test feed.
- **Tray icons on Linux** need a desktop that shows them (most GNOME setups
  need the AppIndicator extension). Without one, **Minimize to the system
  tray** keeps Shipcove running with no icon to bring it back: start Shipcove
  again from your applications to show its window.
- **Moving from WPShip (0.5.0 and older) is not an in-place update.** The new
  names make Shipcove a new program to Windows, Linux and WordPress: uninstall
  WPShip on Windows first, and install Shipcove Receiver next to WPShip
  Receiver ([Moving from WPShip](SETUP.md#moving-from-wpship)). On Linux,
  saved secrets may have to be pasted again.
- The Linux `.deb` and AppImage are not signed, and the `.deb` is not in an
  apt repository, so `apt upgrade` does not update it: install each new
  `.deb` by hand.
- Only 64-bit packages are built: a Windows installer, and a `.deb` and an
  AppImage for x86-64 Linux. No macOS package and no ARM builds.
- **On Linux, a keyring is required.** Secrets are encrypted with the desktop
  keyring (GNOME Keyring or KWallet). Without one, Electron falls back to a
  fixed key that isn't real protection, so Shipcove refuses to save a target.
- **The AppImage does not run on Ubuntu 23.10 and newer** without changing a
  system setting, because Ubuntu blocks the unprivileged sandbox it uses. Use
  the `.deb` there: it installs an AppArmor profile that allows it. Shipcove
  never turns its sandbox off.
