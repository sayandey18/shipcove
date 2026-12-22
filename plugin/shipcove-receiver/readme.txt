=== Shipcove Receiver ===
Contributors: sayandey18
Tags: deployment, migration, wordpress studio, backup, rollback
Requires at least: 6.0
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.3.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Receives deployments from the Shipcove desktop app: publish a WordPress Studio site to this server over HTTPS, with a backup and one-click rollback.

== Description ==

Shipcove Receiver lets the Shipcove desktop app replace this site's content, themes, plugins, media and database with a site built in WordPress Studio. No SSH or FTP is needed: everything goes over this site's HTTPS address, signed with a secret access key.

Every deployment:

* is checked before anything changes (file list, checksums, safe paths, allowed database statements),
* is imported into temporary tables first, then switched in within a few seconds,
* replaces the Studio address with this site's address, including inside serialized and JSON data,
* keeps this site's wp-config.php, the plugin itself and its access keys,
* takes a backup of the database and the replaced folders, so it can be rolled back.

Shipcove Receiver was called WPShip Receiver up to version 1.0.6. See "Moving from WPShip Receiver" below.

The Shipcove desktop app is free and open source: https://github.com/sayandey18/shipcove

== Privacy ==

The plugin contacts no other server, has no tracking and shows no credit on your public pages. It only answers requests signed with an access key that you create on your own site.

* It records when each access key was last used, and from which IP address, so you can spot a key you do not recognise. It also counts failed sign-ins by IP address to block guessing. Both stay in this site's database.
* When you choose "Pull from live" in the desktop app, the plugin sends a copy of this site's database and content, including user accounts, to that app on your computer. Nothing is sent anywhere else.
* Backups of the database and of replaced folders are stored on this server.

== Fonts ==

The settings screen uses Inter and JetBrains Mono, both under the SIL Open Font License 1.1. The font files and licences are in the plugin's assets/fonts folder.

== Trademarks ==

Shipcove is an independent project and is not affiliated with, endorsed by or sponsored by the WordPress Foundation, Automattic Inc., WordPress.com, WordPress Studio, Plesk or any other company named here. WordPress is a trademark of the WordPress Foundation. All other trademarks belong to their respective owners. Names are used only to describe compatibility.

== Installation ==

1. In WordPress admin go to Plugins, Add New, Upload Plugin, and upload shipcove-receiver-1.3.0.zip. Activate it.
2. Go to Settings, Shipcove. Check that "Server checks" shows no problems.
3. Click "Create access key", give the key a name and click Create access key again. Copy the connection string that starts with shipcove1. It is shown only once.
4. Paste the connection string into the Shipcove desktop app when you add this site.

The site must use HTTPS. Backups are stored outside the web root when the hosting has a private folder next to the web root (Plesk does), otherwise in a protected folder inside wp-content. WordPress may be at the top of its domain or in a subfolder (https://example.com/projects/site); several sites side by side in one domain each keep their own backups.

== Moving from WPShip Receiver ==

WordPress sees Shipcove Receiver as a new plugin, so it is installed next to WPShip Receiver rather than over it:

1. Upload and activate shipcove-receiver-1.3.0.zip as above.
2. On activation it deactivates WPShip Receiver and copies its access keys, deployment history and backups. Large backups are copied a little at a time; Settings, Shipcove shows how far it has got. Your existing connection strings keep working.
3. WPShip Receiver's own data is not changed or deleted. Delete WPShip Receiver from the Plugins screen once you no longer need it: that removes only its own copy.

Older WPShip apps (up to 0.5.0) can still publish to this site: the plugin also answers on the old /wp-json/wpship/v1/ address. Settings in wp-config.php that start with WPSHIP_ still work; SHIPCOVE_ is the new name and wins when both are set. If you set WPSHIP_DATA_DIR, set SHIPCOVE_DATA_DIR to a new folder before you delete WPShip Receiver, because deleting it deletes its data folder.

== Frequently Asked Questions ==

= Does it work with SQLite? =

WordPress Studio uses SQLite. The desktop app converts the database to MySQL statements before upload. This plugin only ever writes to this site's MySQL or MariaDB database.

= What is not deployed? =

wp-config.php, the db.php drop-in, the SQLite database file, and PHP or server configuration files inside the uploads folder.

== Changelog ==

= 1.3.0 =
* A publish can send only the site's files (themes, plugins, uploads and the other wp-content folders) and leave the live database exactly as it is: not imported, not backed up, not switched. Rolling such a publish back puts back only the files.
* A publish can also send only the database; the live wp-content folders then stay as they are. This already worked with older versions; Settings > Shipcove now shows which kind each publish was.
* A publish can leave out files the live site already has and list them instead. The plugin copies each one from the live site and checks its SHA-256 before anything goes live; if one was edited on the live site in the meantime, the job stops without changing anything and the app sends every file.
* Settings, Shipcove works better on phones: the Access keys screen and its windows no longer scroll sideways.
* Copy buttons say "Copied", with a small message above the icon buttons, and the text stays readable.
* Settings, Shipcove uses the Shipcove fonts (Inter and JetBrains Mono), served by the plugin itself.
* The page visitors see during a deployment no longer shows the Shipcove logo or "Powered by Shipcove".
* The app can copy this site into a WordPress Studio site ("Pull from live"). The plugin builds one archive of the database and the deployed wp-content folders, moved to the Studio site's address, and the app downloads it in checked parts. Nothing on this site changes; the archive is deleted when the app is done, or after a day. The plugin's own settings, access keys and the plugin itself are left out of the copy.

= 1.2.0 =
* A publish can keep chosen tables from the live site, such as comments, WooCommerce orders and form entries, instead of replacing them with the Studio site's. The live rows are kept whole, with their IDs. Posts, pages and settings still always come from the Studio site.
* Keeping orders works when WooCommerce stores them in its own order tables (High-performance order storage, without compatibility mode), and needs the live site's user accounts kept too. Order IDs stay reserved so new posts and orders never share one.
* Kept comments are counted again for each post, and kept rows that point at a post or form the published site no longer has are reported as warnings.

= 1.1.1 =
* Passes the WordPress Coding Standards and the checks of the official Plugin Check tool: request values are sanitized, file and database operations that must bypass the WordPress APIs say why, and every class and function is documented.
* Uninstalling now deletes files with wp_delete_file().
* No change to how deployments, backups and rollbacks work.

= 1.1.0 =
* WPShip Receiver is now Shipcove Receiver, with a new folder (shipcove-receiver), settings page (Settings, Shipcove) and REST address (/wp-json/shipcove/v1/).
* Moving in from WPShip Receiver: on activation the plugin deactivates WPShip Receiver and copies its access keys, deployment history and backups, leaving the old plugin's data as it was.
* Older WPShip apps keep working: the plugin also answers on /wp-json/wpship/v1/ with the old request headers, connection strings and error codes, and WPSHIP_ settings in wp-config.php still count.

= 1.0.6 =
* Settings, Shipcove has a new layout that matches the redesigned Shipcove app: a centred header with the logo and status, and four tabs (Status, Access keys, Maintenance and Deployments), like WordPress's own Site Health screen. A dot on a tab shows when a check fails or maintenance mode is on.
* The Maintenance tab shows what visitors see while Shipcove switches the site over.
* The page visitors see during a deployment is plainer: the Shipcove boat, the message and a small "Powered by Shipcove" line, in light or dark to match the visitor's device.

= 1.0.5 =
* Settings, Shipcove shows the new Shipcove logo.
* Server check hints no longer assume Plesk: they say where to look in Plesk and in cPanel, or to ask your host. The connect steps name the app's new "Target hosts" page.

= 1.0.4 =
* A new look for Settings, Shipcove: server checks and server limits on one card, how to connect the Shipcove app, maintenance mode, access keys and recent deployments, each on its own card.
* A new access key opens in a window with a Copy button for the connection string, the site address, key ID and secret. The secret is hidden until you click Show, and the window stays open until you tick that you have copied it.
* Revoking a key asks first, in a window that names the key.
* When maintenance mode is on, a banner at the top of the page says since when and has the button to turn it off.
* The page visitors see during a deployment has a cleaner design that also fits phones.

= 1.0.3 =
* Pages work right after a deployment or rollback, with no need to save Settings, Permalinks by hand. The plugin now rebuilds the permalinks the way that button does, with the new site's plugins and theme loaded, and writes WordPress's block in .htaccess (lines outside that block are kept). This fixes sites that were on Plain permalinks before, and WordPress in a subfolder of its domain, where pretty links went to the parent folder's site.
* If .htaccess cannot be written, the deployment ends with a warning that says what to do.

= 1.0.2 =
* Administrators are no longer locked out while a deployment has the site in maintenance mode. Visitors still see the maintenance page, but administrators can log in, use wp-admin and the site, and turn maintenance mode off under Settings, Shipcove. A notice on every admin screen says when maintenance mode is on.
* Updating the plugin also updates its maintenance helper in wp-content/mu-plugins.

= 1.0.1 =
* The Activate button right after uploading the ZIP now works. Before, WordPress pointed it at the plugin's maintenance helper and said "The plugin does not have a valid header."
* WordPress in a subfolder of its domain: backups go to the domain's private folder, in a separate folder for each site, instead of a folder that sites side by side could share.

= 1.0.0 =
* First release.

== Upgrade Notice ==

= 1.3.0 =
Adds files-only publishing, faster repeat publishes that upload only changed files, and copying this site into WordPress Studio. Nothing changes for a publish that sends the whole site.

= 1.2.0 =
Adds keeping comments, orders and form entries from the live site when you publish. Nothing changes for a publish that doesn't use it.

= 1.1.1 =
Code clean-up for the WordPress coding standards. Nothing changes in how the plugin works.

= 1.1.0 =
WPShip Receiver is renamed Shipcove Receiver. Install it next to WPShip Receiver: it takes over the access keys, history and backups and deactivates the old plugin.
