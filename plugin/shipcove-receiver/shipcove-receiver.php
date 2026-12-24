<?php
/**
 * Plugin Name:       Shipcove Receiver
 * Plugin URI:        https://github.com/sayandey18/shipcove
 * Description:       Receives signed deployments from the Shipcove desktop app (WordPress Studio → this site) over HTTPS, with backups and rollback.
 * Version:           1.3.1
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Sayan Dey
 * Author URI:        https://github.com/sayandey18
 * License:           GPL-2.0-or-later
 * Text Domain:       shipcove-receiver
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( defined( 'SHIPCOVE_RECEIVER_VERSION' ) ) {
	// Already loaded (e.g. two copies installed). Never load twice.
	return;
}

// WPShip Receiver is this plugin under its old name (up to 1.0.6). If it was
// loaded first, remember that, so /wpship/v1 is left to it (Shipcove_REST).
// Otherwise claim its "already loaded" constant, so a copy that is still
// installed or listed as active never loads next to this one.
define( 'SHIPCOVE_OLD_RECEIVER_LOADED', defined( 'WPSHIP_RECEIVER_VERSION' ) );
if ( ! defined( 'WPSHIP_RECEIVER_VERSION' ) ) {
	// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedConstantFound -- Old WPShip name.
	define( 'WPSHIP_RECEIVER_VERSION', '1.3.1' );
}

define( 'SHIPCOVE_RECEIVER_VERSION', '1.3.1' );
define( 'SHIPCOVE_PROTOCOL', 1 );
define( 'SHIPCOVE_RECEIVER_FILE', __FILE__ );
define( 'SHIPCOVE_RECEIVER_DIR', __DIR__ );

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
require_once __DIR__ . '/includes/class-sql-exception.php';
require_once __DIR__ . '/includes/class-delta-stale.php';
require_once __DIR__ . '/includes/class-sql-importer.php';
require_once __DIR__ . '/includes/class-sql-dumper.php';
require_once __DIR__ . '/includes/class-search-replace.php';
require_once __DIR__ . '/includes/class-file-ops.php';
require_once __DIR__ . '/includes/class-tar.php';
require_once __DIR__ . '/includes/class-permalinks.php';
require_once __DIR__ . '/includes/class-keep.php';
require_once __DIR__ . '/includes/class-runner.php';
require_once __DIR__ . '/includes/class-exporter.php';
require_once __DIR__ . '/includes/class-rest.php';
require_once __DIR__ . '/includes/class-admin.php';
require_once __DIR__ . '/includes/class-legacy.php';
require_once __DIR__ . '/includes/class-plugin.php';

register_activation_hook( __FILE__, array( 'Shipcove_Plugin', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'Shipcove_Plugin', 'deactivate' ) );

Shipcove_Plugin::boot();
