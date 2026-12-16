<?php
/**
 * Loads WordPress for CLI helper scripts. Reads the site URL from the DB so
 * HTTP_HOST matches what WordPress expects.
 */
if ( PHP_SAPI !== 'cli' ) {
	exit( 1 );
}
$_SERVER['HTTP_HOST']   = getenv( 'E2E_HTTP_HOST' ) ?: 'localhost';
$_SERVER['REQUEST_URI'] = '/';
// E2E_WP_ROOT: the WordPress folder (default the web root; the subfolder
// scenario uses a second site under it).
require rtrim( getenv( 'E2E_WP_ROOT' ) ?: '/var/www/html', '/' ) . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
require_once ABSPATH . 'wp-admin/includes/file.php';
require_once ABSPATH . 'wp-admin/includes/media.php';
require_once ABSPATH . 'wp-admin/includes/image.php';

function e2e_fail( $msg ) {
	fwrite( STDERR, 'E2E ERROR: ' . $msg . "\n" );
	exit( 1 );
}
