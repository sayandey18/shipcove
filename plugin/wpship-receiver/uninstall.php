<?php
/**
 * Removes WPShip's tables, options, flags and stored packages/backups.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

global $wpdb;

$wpship_dir = get_option( 'wpship_data_dir' );
if ( defined( 'WPSHIP_DATA_DIR' ) && WPSHIP_DATA_DIR ) {
	$wpship_dir = WPSHIP_DATA_DIR;
}

foreach ( array( 'jobs', 'log', 'nonces', 'hits' ) as $wpship_t ) {
	$wpdb->query( 'DROP TABLE IF EXISTS `' . $wpdb->base_prefix . 'wpship_' . $wpship_t . '`' ); // phpcs:ignore WordPress.DB
}
foreach ( array( 'wpship_keys', 'wpship_data_dir', 'wpship_db_version' ) as $wpship_o ) {
	delete_option( $wpship_o );
}

foreach ( array( WP_CONTENT_DIR . '/wpship-maintenance.flag', WP_CONTENT_DIR . '/wpship-active.flag', WPMU_PLUGIN_DIR . '/wpship-guard.php' ) as $wpship_f ) {
	if ( is_file( $wpship_f ) ) {
		@unlink( $wpship_f ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
	}
}

/**
 * Delete a directory tree without following symlinks.
 *
 * @param string $dir Path.
 */
function wpship_uninstall_rrmdir( $dir ) {
	if ( is_link( $dir ) || is_file( $dir ) ) {
		@unlink( $dir ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		return;
	}
	if ( ! is_dir( $dir ) ) {
		return;
	}
	foreach ( (array) scandir( $dir ) as $item ) {
		if ( '.' !== $item && '..' !== $item ) {
			wpship_uninstall_rrmdir( $dir . '/' . $item );
		}
	}
	@rmdir( $dir ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
}

// Only delete a folder that WPShip created (it contains jobs/ and backups/).
if ( is_string( $wpship_dir ) && '' !== $wpship_dir && is_dir( $wpship_dir . '/jobs' ) && is_dir( $wpship_dir . '/backups' ) ) {
	wpship_uninstall_rrmdir( $wpship_dir );
}
