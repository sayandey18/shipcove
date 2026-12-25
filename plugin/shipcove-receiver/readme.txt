=== Shipcove Receiver ===
Contributors: sayandey18
Tags: deployment, migration, backup, rollback, restore
Requires at least: 6.0
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.3.1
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

The plugin contacts no other server and has no tracking. It only answers requests signed with an access key that you create on your own site. During a deployment, visitors briefly see a maintenance page that shows the Shipcove logo.

* It records when each access key was last used, and from which IP address, so you can spot a key you do not recognise. It also counts failed sign-ins by IP address to block guessing. Both stay in this site's database.
* When you choose "Pull from live" in the desktop app, the plugin sends a copy of this site's database and content, including user accounts, to that app on your computer. Nothing is sent anywhere else.
* Backups of the database and of replaced folders are stored on this server.

== Fonts ==

The settings screen uses Inter and JetBrains Mono, both under the SIL Open Font License 1.1. The font files and licences are in the plugin's assets/fonts folder.

== Trademarks ==

Shipcove is an independent project and is not affiliated with, endorsed by or sponsored by the WordPress Foundation, Automattic Inc., WordPress.com, WordPress Studio, Plesk or any other company named here. WordPress is a trademark of the WordPress Foundation. All other trademarks belong to their respective owners. Names are used only to describe compatibility.

== Installation ==

1. In WordPress admin go to Plugins, Add New, Upload Plugin, and upload the plugin ZIP. Activate it.
2. Go to Settings, Shipcove. Check that "Server checks" shows no problems.
3. Click "Create access key", give the key a name and click Create access key again. Copy the connection string that starts with shipcove1. It is shown only once.
4. Paste the connection string into the Shipcove desktop app when you add this site.

The site must use HTTPS. Backups are stored outside the web root when the hosting has a private folder next to the web root (Plesk does), otherwise in a protected folder inside wp-content. WordPress may be at the top of its domain or in a subfolder (https://example.com/projects/site); several sites side by side in one domain each keep their own backups.

== Moving from WPShip Receiver ==

WordPress sees Shipcove Receiver as a new plugin, so it is installed next to WPShip Receiver rather than over it:

1. Upload and activate the plugin ZIP as above.
2. On activation it deactivates WPShip Receiver and copies its access keys, deployment history and backups. Large backups are copied a little at a time; Settings, Shipcove shows how far it has got. Your existing connection strings keep working.
3. WPShip Receiver's own data is not changed or deleted. Delete WPShip Receiver from the Plugins screen once you no longer need it: that removes only its own copy.

Older WPShip apps (up to 0.5.0) can still publish to this site: the plugin also answers on the old /wp-json/wpship/v1/ address. Settings in wp-config.php that start with WPSHIP_ still work; SHIPCOVE_ is the new name and wins when both are set. If you set WPSHIP_DATA_DIR, set SHIPCOVE_DATA_DIR to a new folder before you delete WPShip Receiver, because deleting it deletes its data folder.

== Screenshots ==

1. Settings, Shipcove: server checks and status.
2. Access keys: create keys for the desktop app and revoke them when you no longer need them.
3. Maintenance mode: what visitors see while a deployment switches the site over.
4. Recent deployments: each publish or rollback, with its backup status.
5. The maintenance page visitors see during the final few seconds of a deployment.

== Frequently Asked Questions ==

= Does it work with SQLite? =

WordPress Studio uses SQLite. The desktop app converts the database to MySQL statements before upload. This plugin only ever writes to this site's MySQL or MariaDB database.

= What is not deployed? =

wp-config.php, the db.php drop-in, the SQLite database file, and PHP or server configuration files inside the uploads folder.

== Changelog ==

= 1.3.1 =
* Documentation and packaging updates for the WordPress.org Plugin Directory, and the maintenance page shows the Shipcove logo again. Nothing changes in how deployments, backups, rollbacks or Pull from live work.

= 1.3.0 =
* A publish can send only the site's files (themes, plugins, uploads and the other wp-content folders) and leave the live database exactly as it is: not imported, not backed up, not switched. Rolling such a publish back puts back only the files.
* A publish can also send only the database; the live wp-content folders then stay as they are. Settings > Shipcove now shows which kind each publish was.
* A publish can leave out files the live site already has and list them instead. The plugin copies each one from the live site and checks its SHA-256 before anything goes live; if one was edited on the live site in the meantime, the job stops without changing anything and the app sends every file.
* Settings, Shipcove works better on phones, uses the Shipcove fonts (Inter and JetBrains Mono), and its copy buttons say "Copied".
* The page visitors see during a deployment no longer shows the Shipcove logo or "Powered by Shipcove".
* The app can copy this site into a WordPress Studio site ("Pull from live"). The plugin builds one archive of the database and the deployed wp-content folders, moved to the Studio site's address. Nothing on this site changes; the archive is deleted when the app is done, or after a day. The plugin's own settings, access keys and the plugin itself are left out of the copy.

= 1.2.0 =
* A publish can keep chosen tables from the live site, such as comments, WooCommerce orders and form entries, instead of replacing them. The live rows are kept whole, with their IDs. Posts, pages and settings still always come from the Studio site.
* Keeping orders needs WooCommerce's own order tables (High-performance order storage without compatibility mode) and the live site's user accounts kept. Kept rows that point at a post or form the published site no longer has are reported as warnings.

= 1.1.1 =
* Passes the WordPress Coding Standards and the checks of the official Plugin Check tool.
* Uninstalling deletes files with wp_delete_file(). No change to deployments, backups or rollbacks.

= 1.1.0 =
* WPShip Receiver is now Shipcove Receiver, with a new folder, settings page (Settings, Shipcove) and REST address (/wp-json/shipcove/v1/).
* Moving in from WPShip Receiver copies its access keys, deployment history and backups, leaving the old plugin's data as it was. Older WPShip apps still work through /wp-json/wpship/v1/ and WPSHIP_ settings.

= 1.0.6 and earlier =
* Settings, Shipcove gained its tabbed layout, access key dialogs, maintenance controls and deployment list; deployments learned to rebuild permalinks, keep administrators out of maintenance mode, and use a plainer visitor page. The Activate button after upload was fixed in 1.0.1.

== Upgrade Notice ==

= 1.3.1 =
Documentation and packaging updates for the WordPress.org Plugin Directory, and the maintenance page shows the Shipcove logo. No change in how deployments, backups, rollbacks or Pull from live work.

= 1.3.0 =
Adds files-only publishing, faster repeat publishes that upload only changed files, and copying this site into WordPress Studio. Nothing changes for a publish that sends the whole site.

= 1.2.0 =
Adds keeping comments, orders and form entries from the live site when you publish. Nothing changes for a publish that doesn't use it.
