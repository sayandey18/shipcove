<?php
/**
 * Maintenance mode and the must-use guard plugin.
 *
 * WordPress' own .maintenance file would also block the REST API that drives
 * the deployment, so WPShip uses its own flag, checked by a must-use plugin
 * (loaded regardless of the options table) and by the receiver itself.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class WPShip_Maintenance {

	const GUARD = 'wpship-guard.php';

	public static function flag_file() {
		return WP_CONTENT_DIR . '/wpship-maintenance.flag';
	}

	public static function active_file() {
		return WP_CONTENT_DIR . '/wpship-active.flag';
	}

	public static function enable() {
		if ( false === @file_put_contents( self::flag_file(), (string) time() ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			throw new RuntimeException( 'Cannot write the maintenance flag in wp-content.' );
		}
	}

	public static function disable() {
		if ( file_exists( self::flag_file() ) ) {
			@unlink( self::flag_file() ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
	}

	public static function is_on() {
		if ( ! is_file( self::flag_file() ) ) {
			return false;
		}
		$t = (int) @file_get_contents( self::flag_file() ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		return $t > 0 && time() - $t <= 1800;
	}

	/** Mark that a job is running, so the guard keeps the receiver loaded. */
	public static function mark_job_active( $on ) {
		if ( $on ) {
			@file_put_contents( self::active_file(), plugin_basename( WPSHIP_RECEIVER_FILE ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		} elseif ( file_exists( self::active_file() ) ) {
			@unlink( self::active_file() ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
	}

	public static function guard_source() {
		return WPSHIP_RECEIVER_DIR . '/mu/' . self::GUARD;
	}

	/** Install or update the guard in the given mu-plugins directory. */
	public static function install_guard( $mu_dir = null ) {
		$mu_dir = $mu_dir ? $mu_dir : WPMU_PLUGIN_DIR;
		if ( ! is_dir( $mu_dir ) && ! wp_mkdir_p( $mu_dir ) ) {
			return false;
		}
		$target = $mu_dir . '/' . self::GUARD;
		$src    = self::guard_source();
		if ( is_file( $target ) && md5_file( $target ) === md5_file( $src ) ) {
			return true;
		}
		return @copy( $src, $target ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
	}

	public static function remove_guard() {
		$target = WPMU_PLUGIN_DIR . '/' . self::GUARD;
		if ( is_file( $target ) ) {
			@unlink( $target ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
	}

	/** Fallback when the guard could not be installed. */
	public static function maybe_block() {
		if ( defined( 'WPSHIP_GUARD_LOADED' ) || PHP_SAPI === 'cli' || ! self::is_on() ) {
			return;
		}
		$uri   = isset( $_SERVER['REQUEST_URI'] ) ? (string) $_SERVER['REQUEST_URI'] : '';
		$path  = (string) wp_parse_url( $uri, PHP_URL_PATH );
		$route = isset( $_GET['rest_route'] ) ? (string) $_GET['rest_route'] : ''; // phpcs:ignore WordPress.Security.NonceVerification
		if ( false !== strpos( $path, '/wp-json/wpship/v1/' ) || 0 === strpos( $route, '/wpship/v1/' ) ) {
			return;
		}
		status_header( 503 );
		header( 'Retry-After: 30' );
		nocache_headers();
		echo '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Updating</title></head><body><h1>We are updating this site.</h1><p>Please check back in a minute.</p></body></html>';
		exit;
	}
}
