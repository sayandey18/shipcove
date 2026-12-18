<?php
/**
 * Installs WordPress in the current container's /var/www/html if it is not
 * installed yet. Usage: php install-site.php <site-url> <title>
 */
if ( PHP_SAPI !== 'cli' ) {
	exit( 1 );
}
$site_url = rtrim( $argv[1] ?? '', '/' );
$title    = $argv[2] ?? 'Shipcove E2E';
if ( '' === $site_url ) {
	fwrite( STDERR, "site url required\n" );
	exit( 2 );
}
$parts                  = parse_url( $site_url );
$_SERVER['HTTP_HOST']   = $parts['host'] . ( isset( $parts['port'] ) ? ':' . $parts['port'] : '' );
$_SERVER['REQUEST_URI'] = ( $parts['path'] ?? '' ) . '/';
$_SERVER['HTTPS']       = 'https' === $parts['scheme'] ? 'on' : 'off';

define( 'WP_INSTALLING', true );
require rtrim( getenv( 'E2E_WP_ROOT' ) ?: '/var/www/html', '/' ) . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/upgrade.php';

if ( is_blog_installed() ) {
	echo "already installed\n";
	exit( 0 );
}
$result = wp_install( $title, 'admin', 'admin@example.test', false, '', 'e2e-admin-password' );
if ( is_wp_error( $result ) ) {
	fwrite( STDERR, $result->get_error_message() . "\n" );
	exit( 1 );
}
update_option( 'siteurl', $site_url );
update_option( 'home', $site_url );
echo 'installed ' . $site_url . ' using ' . ( defined( 'DB_ENGINE' ) ? DB_ENGINE : 'mysql' ) . "\n";
