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

	/** The option holding the site owner's own maintenance page text (kept on every publish, see Shipcove_DB::OWN_OPTIONS). */
	const TEXT_OPTION = 'shipcove_maintenance_text';

	/** Longest heading and message, in characters. */
	const TITLE_MAX   = 120;
	const MESSAGE_MAX = 600;

	/**
	 * Shipcove's own wording for the maintenance page. The guard has its own copy,
	 * because it runs without WordPress or this class.
	 *
	 * @return array array( 'title' => string, 'message' => string ).
	 */
	public static function default_text() {
		return array(
			'title'   => 'We are updating this site.',
			'message' => 'It will be back in a few minutes. Thank you for your patience.',
		);
	}

	/**
	 * Cleans the heading and message a site owner typed: plain text only, no
	 * tags, trimmed and cut to length. An empty value means Shipcove's wording.
	 *
	 * @param mixed $title   The heading.
	 * @param mixed $message The message; line breaks are kept.
	 * @return array array( 'title' => string, 'message' => string ).
	 */
	public static function clean_text( $title, $message ) {
		$title   = is_string( $title ) ? $title : '';
		$message = is_string( $message ) ? $message : '';
		$title   = trim( (string) preg_replace( '/\s+/u', ' ', self::strip( $title ) ) );
		$message = str_replace( array( "\r\n", "\r" ), "\n", self::strip( $message ) );
		$message = (string) preg_replace( '/[ \t]+/u', ' ', $message );
		$message = trim( (string) preg_replace( '/\n{3,}/', "\n\n", $message ) );
		return array(
			'title'   => self::cut( $title, self::TITLE_MAX ),
			'message' => self::cut( $message, self::MESSAGE_MAX ),
		);
	}

	/**
	 * Removes tags and control characters (other than line breaks), and any
	 * bytes that are not valid UTF-8.
	 *
	 * @param string $text Text to clean.
	 * @return string
	 */
	private static function strip( $text ) {
		if ( function_exists( 'mb_convert_encoding' ) ) {
			$text = (string) mb_convert_encoding( $text, 'UTF-8', 'UTF-8' );
		}
		$text = function_exists( 'wp_strip_all_tags' ) ? wp_strip_all_tags( $text ) : strip_tags( $text ); // phpcs:ignore WordPress.WP.AlternativeFunctions.strip_tags_strip_tags -- Unit tests run without WordPress.
		return (string) preg_replace( '/[\x00-\x09\x0B-\x1F\x7F]/u', '', $text );
	}

	/**
	 * Cuts text to a number of characters.
	 *
	 * @param string $text Text.
	 * @param int    $max  Characters.
	 * @return string
	 */
	private static function cut( $text, $max ) {
		if ( function_exists( 'mb_substr' ) ) {
			return trim( mb_substr( $text, 0, $max, 'UTF-8' ) );
		}
		return trim( (string) preg_replace( '/^(.{0,' . (int) $max . '}).*$/su', '$1', $text ) );
	}

	/**
	 * The site owner's own text, as saved under Settings > Shipcove > Maintenance.
	 * Empty fields fall back to Shipcove's wording on the page.
	 *
	 * @return array array( 'title' => string, 'message' => string ), both '' when nothing was saved.
	 */
	public static function saved_text() {
		$saved = function_exists( 'get_option' ) ? get_option( self::TEXT_OPTION ) : false;
		if ( ! is_array( $saved ) ) {
			return array(
				'title'   => '',
				'message' => '',
			);
		}
		return self::clean_text( isset( $saved['title'] ) ? $saved['title'] : '', isset( $saved['message'] ) ? $saved['message'] : '' );
	}

	/**
	 * What visitors will see: the saved text, with Shipcove's wording for what was left empty.
	 *
	 * @return array array( 'title' => string, 'message' => string ).
	 */
	public static function page_text() {
		$saved   = self::saved_text();
		$default = self::default_text();
		return array(
			'title'   => '' !== $saved['title'] ? $saved['title'] : $default['title'],
			'message' => '' !== $saved['message'] ? $saved['message'] : $default['message'],
		);
	}

	/**
	 * Saves the maintenance page text. Empty fields, or Shipcove's own wording,
	 * remove the setting. While maintenance mode is on, the page changes at once.
	 *
	 * @param mixed $title   The heading.
	 * @param mixed $message The message.
	 * @return array The cleaned text that was saved.
	 */
	public static function save_text( $title, $message ) {
		$clean   = self::clean_text( $title, $message );
		$default = self::default_text();
		if ( $clean['title'] === $default['title'] ) {
			$clean['title'] = '';
		}
		if ( $clean['message'] === $default['message'] ) {
			$clean['message'] = '';
		}
		if ( '' === $clean['title'] && '' === $clean['message'] ) {
			delete_option( self::TEXT_OPTION );
		} else {
			update_option( self::TEXT_OPTION, $clean, false );
		}
		if ( self::is_on() ) {
			@file_put_contents( self::flag_file(), self::flag_contents( self::started_at(), $clean, self::language() ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
		return $clean;
	}

	/**
	 * What the maintenance flag holds: the time maintenance mode was turned on,
	 * then, when the site owner set their own text, a line of JSON with it. The
	 * guard reads both without WordPress or the database, which are being
	 * swapped while the page is shown. Older guards read only the time.
	 *
	 * @param int    $started When maintenance mode was turned on (Unix time).
	 * @param array  $text    From saved_text(): empty fields mean Shipcove's wording.
	 * @param string $lang    The site's language, like "de-DE", for the page's lang attribute.
	 * @return string
	 */
	public static function flag_contents( $started, $text, $lang = '' ) {
		$body = (string) (int) $started;
		$text = array_filter(
			array(
				'title'   => isset( $text['title'] ) ? (string) $text['title'] : '',
				'message' => isset( $text['message'] ) ? (string) $text['message'] : '',
			),
			'strlen'
		);
		if ( ! $text ) {
			return $body;
		}
		if ( preg_match( '/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/', (string) $lang ) ) {
			$text['lang'] = (string) $lang;
		}
		$json = json_encode( $text, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ); // phpcs:ignore WordPress.WP.AlternativeFunctions.json_encode_json_encode -- Also runs in the unit tests without WordPress.
		return is_string( $json ) ? $body . "\n" . $json : $body;
	}

	/**
	 * The site's language, like "en-US".
	 *
	 * @return string
	 */
	private static function language() {
		return function_exists( 'get_bloginfo' ) ? (string) get_bloginfo( 'language' ) : '';
	}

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
		if ( false === @file_put_contents( self::flag_file(), self::flag_contents( time(), self::saved_text(), self::language() ) ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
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
