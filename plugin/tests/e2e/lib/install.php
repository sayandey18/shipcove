<?php
// Installs WordPress in DIR with URL. usage: php install.php DIR URL TITLE
[$_, $dir, $url, $title] = $argv;
$_SERVER['HTTP_HOST']   = parse_url( $url, PHP_URL_HOST ) . ':' . parse_url( $url, PHP_URL_PORT );
$_SERVER['REQUEST_URI'] = '/';
$_SERVER['SERVER_NAME'] = 'localhost';
define( 'WP_INSTALLING', true );
require $dir . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/upgrade.php';
$r = wp_install( $title, 'admin', 'admin@example.test', true, '', 'admin-pass-123' );
update_option( 'siteurl', $url );
update_option( 'home', $url );
update_option( 'permalink_structure', '/%postname%/' );
echo "installed {$title}\n";
