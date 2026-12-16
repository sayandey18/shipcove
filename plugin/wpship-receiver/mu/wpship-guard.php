<?php
/**
 * WPShip Guard: the source of the must-use plugin that WPShip Receiver copies
 * into wp-content/mu-plugins. Shows a maintenance page while a deployment
 * swaps files and tables, and keeps the receiver loaded during a deployment.
 *
 * This copy has no plugin header on purpose. WordPress reads plugin headers
 * from every PHP file one folder deep inside a plugin's folder, and after an
 * upload its Activate button points at the first one by name. With a header
 * here, that was this file, and WordPress refused to activate it. The header
 * is added by WPShip_Maintenance::guard_contents() when the file is copied.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! defined( 'WPSHIP_GUARD_LOADED' ) ) {
	define( 'WPSHIP_GUARD_LOADED', true );

	function wpship_guard_is_api_request() {
		$uri   = isset( $_SERVER['REQUEST_URI'] ) ? (string) $_SERVER['REQUEST_URI'] : '';
		$path  = (string) parse_url( $uri, PHP_URL_PATH );
		$route = isset( $_GET['rest_route'] ) ? (string) $_GET['rest_route'] : ''; // phpcs:ignore WordPress.Security.NonceVerification
		return false !== strpos( $path, '/wp-json/wpship/v1/' ) || 0 === strpos( $route, '/wpship/v1/' );
	}

	function wpship_guard_maintenance() {
		if ( PHP_SAPI === 'cli' || wpship_guard_is_api_request() ) {
			return;
		}
		$flag = WP_CONTENT_DIR . '/wpship-maintenance.flag';
		if ( ! is_file( $flag ) ) {
			return;
		}
		$started = (int) @file_get_contents( $flag ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( $started <= 0 || time() - $started > 1800 ) {
			return; // Never lock a site out for more than 30 minutes.
		}
		if ( ! headers_sent() ) {
			header( 'HTTP/1.1 503 Service Unavailable' );
			header( 'Retry-After: 30' );
			header( 'Content-Type: text/html; charset=utf-8' );
			header( 'Cache-Control: no-store' );
		}
		echo '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Updating</title>'
			. '<style>body{font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;color:#1d2327}</style>'
			. '</head><body><div><h1>We are updating this site.</h1><p>Please check back in a minute.</p></div></body></html>';
		exit;
	}

	wpship_guard_maintenance();

	// During a deployment, make sure the receiver stays loaded even if the
	// freshly imported options table does not list it yet.
	$wpship_active_flag = WP_CONTENT_DIR . '/wpship-active.flag';
	if ( is_file( $wpship_active_flag ) ) {
		$wpship_base = trim( (string) @file_get_contents( $wpship_active_flag ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( preg_match( '~^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\.php$~', $wpship_base ) && is_file( WP_PLUGIN_DIR . '/' . $wpship_base ) ) {
			add_filter(
				'option_active_plugins',
				function ( $plugins ) use ( $wpship_base ) {
					$plugins = is_array( $plugins ) ? $plugins : array();
					if ( ! in_array( $wpship_base, $plugins, true ) ) {
						$plugins[] = $wpship_base;
					}
					return $plugins;
				}
			);
		}
	}
	unset( $wpship_active_flag, $wpship_base );
}
