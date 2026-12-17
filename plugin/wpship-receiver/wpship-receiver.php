<?php
/**
 * Plugin Name:       WPShip Receiver
 * Plugin URI:        https://github.com/sayanmatrix/wpship
 * Description:       Receives signed deployments from the WPShip desktop app (WordPress Studio → this site) over HTTPS, with backups and rollback.
 * Version:           1.0.4
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            WPShip
 * License:           GPL-2.0-or-later
 * Text Domain:       wpship-receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( defined( 'WPSHIP_RECEIVER_VERSION' ) ) {
	// Already loaded (e.g. two copies installed). Never load twice.
	return;
}

define( 'WPSHIP_RECEIVER_VERSION', '1.0.4' );
define( 'WPSHIP_PROTOCOL', 1 );
define( 'WPSHIP_RECEIVER_FILE', __FILE__ );
define( 'WPSHIP_RECEIVER_DIR', __DIR__ );

// Load every class up front: during a deployment the plugins directory is
// swapped, so nothing may be lazily included from disk mid-request.
require_once __DIR__ . '/includes/class-util.php';
require_once __DIR__ . '/includes/class-storage.php';
require_once __DIR__ . '/includes/class-keys.php';
require_once __DIR__ . '/includes/class-db.php';
require_once __DIR__ . '/includes/class-jobs.php';
require_once __DIR__ . '/includes/class-auth.php';
require_once __DIR__ . '/includes/class-maintenance.php';
require_once __DIR__ . '/includes/class-package-validator.php';
require_once __DIR__ . '/includes/class-sql-reader.php';
require_once __DIR__ . '/includes/class-sql-importer.php';
require_once __DIR__ . '/includes/class-sql-dumper.php';
require_once __DIR__ . '/includes/class-search-replace.php';
require_once __DIR__ . '/includes/class-file-ops.php';
require_once __DIR__ . '/includes/class-permalinks.php';
require_once __DIR__ . '/includes/class-runner.php';
require_once __DIR__ . '/includes/class-rest.php';
require_once __DIR__ . '/includes/class-admin.php';
require_once __DIR__ . '/includes/class-plugin.php';

register_activation_hook( __FILE__, array( 'WPShip_Plugin', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'WPShip_Plugin', 'deactivate' ) );

WPShip_Plugin::boot();
