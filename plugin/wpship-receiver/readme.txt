=== WPShip Receiver ===
Contributors: wpship
Tags: deployment, migration, wordpress studio, backup, rollback
Requires at least: 6.0
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.0.6
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Receives deployments from the WPShip desktop app: publish a WordPress Studio site to this server over HTTPS, with a backup and one-click rollback.

== Description ==

WPShip Receiver lets the WPShip desktop app replace this site's content, themes, plugins, media and database with a site built in WordPress Studio. No SSH or FTP is needed: everything goes over this site's HTTPS address, signed with a secret access key.

Every deployment:

* is checked before anything changes (file list, checksums, safe paths, allowed database statements),
* is imported into temporary tables first, then switched in within a few seconds,
* replaces the Studio address with this site's address, including inside serialized and JSON data,
* keeps this site's wp-config.php, the plugin itself and its access keys,
* takes a backup of the database and the replaced folders, so it can be rolled back.

== Installation ==

1. In WordPress admin go to Plugins, Add New, Upload Plugin, and upload wpship-receiver-1.0.6.zip. Activate it.
2. Go to Settings, WPShip. Check that "Server checks" shows no problems.
3. Click "Create access key", give the key a name and click Create access key again. Copy the connection string that starts with wpship1. It is shown only once.
4. Paste the connection string into the WPShip desktop app when you add this site.

The site must use HTTPS. Backups are stored outside the web root when the hosting has a private folder next to the web root (Plesk does), otherwise in a protected folder inside wp-content. WordPress may be at the top of its domain or in a subfolder (https://example.com/projects/site); several sites side by side in one domain each keep their own backups.

== Frequently Asked Questions ==

= Does it work with SQLite? =

WordPress Studio uses SQLite. The desktop app converts the database to MySQL statements before upload. This plugin only ever writes to this site's MySQL or MariaDB database.

= What is not deployed? =

wp-config.php, the db.php drop-in, the SQLite database file, and PHP or server configuration files inside the uploads folder.

== Changelog ==

= 1.0.6 =
* Settings, WPShip has a new layout that matches the redesigned WPShip app: a centred header with the logo and status, and four tabs (Status, Access keys, Maintenance and Deployments), like WordPress's own Site Health screen. A dot on a tab shows when a check fails or maintenance mode is on.
* The Maintenance tab shows what visitors see while WPShip switches the site over.
* The page visitors see during a deployment is plainer: the WPShip boat, the message and a small "Powered by WPShip" line, in light or dark to match the visitor's device.

= 1.0.5 =
* Settings, WPShip shows the new WPShip logo.
* Server check hints no longer assume Plesk: they say where to look in Plesk and in cPanel, or to ask your host. The connect steps name the app's new "Target hosts" page.

= 1.0.4 =
* A new look for Settings, WPShip: server checks and server limits on one card, how to connect the WPShip app, maintenance mode, access keys and recent deployments, each on its own card.
* A new access key opens in a window with a Copy button for the connection string, the site address, key ID and secret. The secret is hidden until you click Show, and the window stays open until you tick that you have copied it.
* Revoking a key asks first, in a window that names the key.
* When maintenance mode is on, a banner at the top of the page says since when and has the button to turn it off.
* The page visitors see during a deployment has a cleaner design that also fits phones.

= 1.0.3 =
* Pages work right after a deployment or rollback, with no need to save Settings, Permalinks by hand. The plugin now rebuilds the permalinks the way that button does, with the new site's plugins and theme loaded, and writes WordPress's block in .htaccess (lines outside that block are kept). This fixes sites that were on Plain permalinks before, and WordPress in a subfolder of its domain, where pretty links went to the parent folder's site.
* If .htaccess cannot be written, the deployment ends with a warning that says what to do.

= 1.0.2 =
* Administrators are no longer locked out while a deployment has the site in maintenance mode. Visitors still see the maintenance page, but administrators can log in, use wp-admin and the site, and turn maintenance mode off under Settings, WPShip. A notice on every admin screen says when maintenance mode is on.
* Updating the plugin also updates its maintenance helper in wp-content/mu-plugins.

= 1.0.1 =
* The Activate button right after uploading the ZIP now works. Before, WordPress pointed it at the plugin's maintenance helper and said "The plugin does not have a valid header."
* WordPress in a subfolder of its domain: backups go to the domain's private folder, in a separate folder for each site, instead of a folder that sites side by side could share.

= 1.0.0 =
* First release.
