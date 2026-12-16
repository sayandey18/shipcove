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

	/**
	 * The must-use plugin as it is written to mu-plugins: the source file with
	 * its plugin header added. The source carries no header so that WordPress
	 * never mistakes it for the receiver's main file (see mu/wpship-guard.php).
	 *
	 * @param string|null $src Source file (tests pass their own).
	 * @return string|false
	 */
	public static function guard_contents( $src = null ) {
		$src  = $src ? $src : self::guard_source();
		$body = @file_get_contents( $src ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( ! is_string( $body ) || 0 !== strpos( $body, '<?php' ) ) {
			return false;
		}
		$body = ltrim( substr( $body, 5 ), "\r\n" );
		// Drop the source's own comment block; the header below replaces it.
		if ( 0 === strpos( $body, '/**' ) ) {
			$end = strpos( $body, '*/' );
			if ( false !== $end ) {
				$body = ltrim( substr( $body, $end + 2 ), "\r\n" );
			}
		}
		$version = defined( 'WPSHIP_RECEIVER_VERSION' ) ? WPSHIP_RECEIVER_VERSION : '0';
		// Built from pieces so that this file itself never holds a line that
		// WordPress would read as a plugin header.
		$header = "<?php\n/**\n"
			. ' * Plugin' . " Name: WPShip Guard\n"
			. " * Description: Installed by WPShip Receiver. Shows a maintenance page while a deployment swaps files and tables, and keeps the receiver loaded during a deployment. Safe to delete when WPShip Receiver is not installed.\n"
			. ' * Version: ' . $version . "\n"
			. " */\n\n";
		return $header . $body;
	}

	/** Install or update the guard in the given mu-plugins directory. */
	public static function install_guard( $mu_dir = null ) {
		$mu_dir = $mu_dir ? $mu_dir : WPMU_PLUGIN_DIR;
		if ( ! is_dir( $mu_dir ) && ! wp_mkdir_p( $mu_dir ) ) {
			return false;
		}
		$target   = $mu_dir . '/' . self::GUARD;
		$contents = self::guard_contents();
		if ( false === $contents ) {
			return false;
		}
		if ( is_file( $target ) && @file_get_contents( $target ) === $contents ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			return true;
		}
		// Write next to it and rename, so a request never loads a half-written file.
		$tmp = $mu_dir . '/.wpship-guard-' . bin2hex( random_bytes( 6 ) ) . '.tmp';
		if ( strlen( $contents ) !== @file_put_contents( $tmp, $contents ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			@unlink( $tmp ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			return false;
		}
		if ( ! @rename( $tmp, $target ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			@unlink( $tmp ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			return false;
		}
		return true;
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
