<?php
/**
 * Maintenance mode and the must-use guard plugin.
 *
 * WordPress' own .maintenance file would also block the REST API that drives
 * the deployment, so Shipcove uses its own flag, checked by a must-use plugin
 * (loaded regardless of the options table) and by the receiver itself.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// The flags and the guard are small files in wp-content that must work while a
// deployment swaps folders, and in the unit tests without WordPress. The guard is
// written next to its place and renamed in, so no request loads a half-written file.
// WP_Filesystem may need FTP details that a REST request does not have.
// phpcs:disable WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents, WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents, WordPress.WP.AlternativeFunctions.unlink_unlink, WordPress.WP.AlternativeFunctions.rename_rename

/**
 * Turns maintenance mode on and off, and installs the must-use plugin that
 * enforces it.
 */
class Shipcove_Maintenance {

	const GUARD = 'shipcove-guard.php';

	/**
	 * The file whose presence turns maintenance mode on.
	 *
	 * @return string
	 */
	public static function flag_file() {
		return WP_CONTENT_DIR . '/shipcove-maintenance.flag';
	}

	/**
	 * The file that marks a running job, so the guard keeps the receiver loaded.
	 *
	 * @return string
	 */
	public static function active_file() {
		return WP_CONTENT_DIR . '/shipcove-active.flag';
	}

	/**
	 * Turns maintenance mode on.
	 *
	 * @throws RuntimeException When the flag cannot be written.
	 */
	public static function enable() {
		if ( false === @file_put_contents( self::flag_file(), (string) time() ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			throw new RuntimeException( 'Cannot write the maintenance flag in wp-content.' );
		}
	}

	/**
	 * Turns maintenance mode off.
	 */
	public static function disable() {
		if ( file_exists( self::flag_file() ) ) {
			@unlink( self::flag_file() ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
	}

	/**
	 * Whether maintenance mode is on. It turns itself off after 30 minutes.
	 *
	 * @return bool
	 */
	public static function is_on() {
		$t = self::started_at();
		return $t > 0 && time() - $t <= 1800;
	}

	/** When maintenance mode was turned on (Unix time), or 0 when there is no flag. */
	public static function started_at() {
		if ( ! is_file( self::flag_file() ) ) {
			return 0;
		}
		return max( 0, (int) @file_get_contents( self::flag_file() ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
	}

	/**
	 * Mark that a job is running, so the guard keeps the receiver loaded.
	 *
	 * @param bool $on Whether a job is running.
	 */
	public static function mark_job_active( $on ) {
		if ( $on ) {
			@file_put_contents( self::active_file(), plugin_basename( SHIPCOVE_RECEIVER_FILE ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		} elseif ( file_exists( self::active_file() ) ) {
			@unlink( self::active_file() ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
	}

	/**
	 * The source of the must-use plugin, inside this plugin.
	 *
	 * @return string
	 */
	public static function guard_source() {
		return SHIPCOVE_RECEIVER_DIR . '/mu/' . self::GUARD;
	}

	/**
	 * The must-use plugin as it is written to mu-plugins: the source file with
	 * its plugin header added. The source carries no header so that WordPress
	 * never mistakes it for the receiver's main file (see mu/shipcove-guard.php).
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
		$version = defined( 'SHIPCOVE_RECEIVER_VERSION' ) ? SHIPCOVE_RECEIVER_VERSION : '0';
		// Built from pieces so that this file itself never holds a line that
		// WordPress would read as a plugin header.
		$header = "<?php\n/**\n"
			. ' * Plugin' . " Name: Shipcove Guard\n"
			. " * Description: Installed by Shipcove Receiver. Shows a maintenance page while a deployment swaps files and tables, and keeps the receiver loaded during a deployment. Safe to delete when Shipcove Receiver is not installed.\n"
			. ' * Version: ' . $version . "\n"
			. " */\n\n";
		return $header . $body;
	}

	/**
	 * Install or update the guard in the given mu-plugins directory.
	 *
	 * @param string|null $mu_dir The mu-plugins folder; null for the site's own.
	 */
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
		$tmp = $mu_dir . '/.shipcove-guard-' . bin2hex( random_bytes( 6 ) ) . '.tmp';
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

	/**
	 * Deletes the must-use plugin.
	 */
	public static function remove_guard() {
		$target = WPMU_PLUGIN_DIR . '/' . self::GUARD;
		if ( is_file( $target ) ) {
			@unlink( $target ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
	}

	/**
	 * Fallback when the guard could not be installed in mu-plugins: run the
	 * guard's own code from the receiver's folder. It shows visitors the
	 * maintenance page and keeps wp-admin open for administrators.
	 */
	public static function maybe_block() {
		if ( defined( 'SHIPCOVE_GUARD_LOADED' ) || PHP_SAPI === 'cli' || ! self::is_on() ) {
			return;
		}
		require_once self::guard_source();
	}

	/**
	 * Keep the installed guard up to date. Cheap when it already is: it compares
	 * the file with what it should hold. Runs when an administrator opens a
	 * wp-admin screen, so a guard left over from an older receiver is replaced
	 * even if the version check in Shipcove_Plugin::maybe_upgrade() was skipped.
	 * Skipped while a deployment runs, because that swaps mu-plugins itself.
	 */
	public static function refresh_guard() {
		if ( is_file( self::active_file() ) ) {
			return;
		}
		if ( function_exists( 'wp_doing_ajax' ) && wp_doing_ajax() ) {
			return;
		}
		if ( ! function_exists( 'current_user_can' ) || ! current_user_can( 'manage_options' ) ) {
			return;
		}
		self::install_guard();
	}
}
