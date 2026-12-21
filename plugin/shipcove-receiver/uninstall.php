<?php
/**
 * Removes Shipcove's tables, options, flags and stored packages/backups.
 *
 * It never touches what the plugin left behind under its old name, WPShip
 * Receiver (wpship_* tables and options, wpship-* flags and its data folder):
 * those belong to that plugin and are removed only when it is deleted.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

global $wpdb;

$shipcove_dir = get_option( 'shipcove_data_dir' );
if ( defined( 'SHIPCOVE_DATA_DIR' ) && SHIPCOVE_DATA_DIR ) {
	$shipcove_dir = SHIPCOVE_DATA_DIR;
} elseif ( defined( 'WPSHIP_DATA_DIR' ) && WPSHIP_DATA_DIR ) {
	$shipcove_dir = WPSHIP_DATA_DIR; // The old constant, still honoured by the plugin.
}

// The folder WPShip Receiver used. If Shipcove shares it (only WPSHIP_DATA_DIR
// is set), it is left alone: it still holds that plugin's backups.
$shipcove_legacy_dirs = array( get_option( 'wpship_data_dir' ) );
if ( defined( 'WPSHIP_DATA_DIR' ) && WPSHIP_DATA_DIR ) {
	$shipcove_legacy_dirs[] = WPSHIP_DATA_DIR;
}

foreach ( array( 'jobs', 'log', 'nonces', 'hits' ) as $shipcove_t ) {
	$wpdb->query( 'DROP TABLE IF EXISTS `' . $wpdb->base_prefix . 'shipcove_' . $shipcove_t . '`' ); // phpcs:ignore WordPress.DB
}
foreach ( array( 'shipcove_keys', 'shipcove_data_dir', 'shipcove_db_version', 'shipcove_flush_rewrite', 'shipcove_legacy_migration', 'shipcove_maintenance_text' ) as $shipcove_o ) {
	delete_option( $shipcove_o );
}

foreach ( array( WP_CONTENT_DIR . '/shipcove-maintenance.flag', WP_CONTENT_DIR . '/shipcove-active.flag', WPMU_PLUGIN_DIR . '/shipcove-guard.php' ) as $shipcove_f ) {
	if ( is_file( $shipcove_f ) ) {
		wp_delete_file( $shipcove_f );
	}
}

/**
 * Delete a directory tree without following symlinks.
 *
 * @param string $dir Path.
 */
function shipcove_uninstall_rrmdir( $dir ) {
	if ( is_link( $dir ) || is_file( $dir ) ) {
		wp_delete_file( $dir );
		return;
	}
	if ( ! is_dir( $dir ) ) {
		return;
	}
	foreach ( (array) scandir( $dir ) as $item ) {
		if ( '.' !== $item && '..' !== $item ) {
			shipcove_uninstall_rrmdir( $dir . '/' . $item );
		}
	}
	// The folder is empty by now. WP_Filesystem is not set up during uninstall and may need FTP details.
	@rmdir( $dir ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions.file_system_operations_rmdir
}

/**
 * Whether two folder paths name the same folder.
 *
 * @param mixed $a Path.
 * @param mixed $b Path.
 */
function shipcove_uninstall_same_dir( $a, $b ) {
	if ( ! is_string( $a ) || ! is_string( $b ) || '' === $a || '' === $b ) {
		return false;
	}
	$ra = realpath( $a );
	$rb = realpath( $b );
	if ( false !== $ra && false !== $rb ) {
		return $ra === $rb;
	}
	return rtrim( str_replace( '\\', '/', $a ), '/' ) === rtrim( str_replace( '\\', '/', $b ), '/' );
}

$shipcove_shared = false;
foreach ( $shipcove_legacy_dirs as $shipcove_l ) {
	$shipcove_shared = $shipcove_shared || shipcove_uninstall_same_dir( $shipcove_dir, $shipcove_l );
}

// Only delete a folder that Shipcove created (it contains jobs/ and backups/).
if ( ! $shipcove_shared && is_string( $shipcove_dir ) && '' !== $shipcove_dir && is_dir( $shipcove_dir . '/jobs' ) && is_dir( $shipcove_dir . '/backups' ) ) {
	shipcove_uninstall_rrmdir( $shipcove_dir );
}
