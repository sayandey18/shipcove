<?php
/**
 * Rebuilds the site's permalinks after a deployment or rollback, the same way
 * Settings → Permalinks → Save Changes does.
 *
 * WordPress keeps pretty links working with two things: the rewrite_rules
 * option and, on Apache and LiteSpeed, a "# BEGIN WordPress" block in the
 * site folder's .htaccess. A deployment brings the Studio site's permalink
 * setting, plugins and theme, but the server's .htaccess is not part of the
 * package. If production was on Plain permalinks, or its .htaccess had no
 * WordPress block (common for a site in a subfolder), pretty links then go to
 * the parent folder's site or to a server 404 until someone saves the
 * permalink settings by hand.
 *
 * The rules must be built by a request that runs the new site's plugins and
 * theme, so that their post types and taxonomies are included. The request
 * that finishes a job still runs the old site's code, so it only leaves a
 * flag; the next request (the desktop app's own status call right after the
 * job, or the first visitor) does a full flush on wp_loaded, once.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Rebuilds permalinks once after a deployment or rollback.
 */
class Shipcove_Permalinks {

	/** Option that asks the next request to rebuild permalinks. Holds JSON {job, at}. */
	const FLAG = 'shipcove_flush_rewrite';

	/**
	 * Hooks the permalink rebuild into WordPress.
	 */
	public static function init() {
		// Late on wp_loaded: every plugin and the theme have registered their
		// post types, taxonomies and rewrite rules on init by then.
		add_action( 'wp_loaded', array( __CLASS__, 'maybe_flush' ), 100 );
	}

	/**
	 * Called at the end of a deployment or rollback, after the switch. Deletes
	 * the stored rules and asks the next request for a full flush.
	 *
	 * @param string $options_table The live options table (prefix + "options").
	 * @param string $job_id        The job to report the result to.
	 */
	public static function request_flush( $options_table, $job_id ) {
		$t = Shipcove_DB::ident( $options_table );
		Shipcove_DB::q( 'DELETE FROM ' . $t . ' WHERE option_name IN (' . Shipcove_DB::quote( 'rewrite_rules' ) . ', ' . Shipcove_DB::quote( self::FLAG ) . ')' );
		$value = wp_json_encode(
			array(
				'job' => (string) $job_id,
				'at'  => time(),
			)
		);
		Shipcove_DB::q( 'INSERT INTO ' . $t . ' (option_name, option_value, autoload) VALUES (' . Shipcove_DB::quote( self::FLAG ) . ', ' . Shipcove_DB::quote( $value ) . ", 'yes')" );
		foreach ( array( 'rewrite_rules', self::FLAG, 'alloptions', 'notoptions' ) as $key ) {
			wp_cache_delete( $key, 'options' );
		}
	}

	/** On wp_loaded: if a job asked for it, rebuild permalinks once. */
	public static function maybe_flush() {
		$raw = get_option( self::FLAG );
		if ( ! $raw ) {
			return;
		}
		// While a job is switching the site, wait for it to finish.
		if ( Shipcove_Maintenance::is_on() ) {
			return;
		}
		global $wpdb;
		// Claim the flag: only the request that deletes it does the flush.
		$claimed = $wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name = %s", self::FLAG ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		foreach ( array( self::FLAG, 'alloptions', 'notoptions' ) as $key ) {
			wp_cache_delete( $key, 'options' );
		}
		if ( 1 !== (int) $claimed ) {
			return;
		}
		$data   = is_string( $raw ) ? json_decode( $raw, true ) : null;
		$job_id = is_array( $data ) && isset( $data['job'] ) ? (string) $data['job'] : '';
		try {
			$result = self::flush();
		} catch ( Throwable $e ) {
			$result = array(
				'status'  => 'error',
				'warning' => 'Could not rebuild the permalinks: ' . $e->getMessage() . ' Open Settings → Permalinks in wp-admin and press Save Changes.',
			);
		}
		self::report( $job_id, $result );
	}

	/**
	 * Full flush, as Settings → Permalinks → Save Changes does: rebuilds the
	 * rewrite_rules option and, where the server uses them, the WordPress
	 * block in .htaccess (or web.config on IIS). Lines outside that block are
	 * left as they are.
	 *
	 * @return array {status, info?, warning?}
	 */
	public static function flush() {
		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/misc.php';
		flush_rewrite_rules( true );
		return self::describe();
	}

	/** What the flush did, read back from the site. */
	public static function describe() {
		global $wp_rewrite, $is_apache, $is_iis7;
		if ( ! $wp_rewrite->using_permalinks() ) {
			return array(
				'status' => 'plain',
				'info'   => 'Permalinks are set to Plain, so no rewrite rules are needed.',
			);
		}
		$count = is_array( $wp_rewrite->rules ) ? count( $wp_rewrite->rules ) : 0;
		if ( $wp_rewrite->using_index_permalinks() ) {
			return array(
				'status' => 'index',
				'info'   => 'Rebuilt ' . $count . ' rewrite rules. Links go through index.php, so the server needs no rewrite rules.',
			);
		}
		if ( $is_apache && got_mod_rewrite() ) {
			$file     = get_home_path() . '.htaccess';
			$expected = '';
			foreach ( explode( "\n", $wp_rewrite->mod_rewrite_rules() ) as $line ) {
				if ( 0 === strpos( trim( $line ), 'RewriteBase ' ) ) {
					$expected = trim( $line );
				}
			}
			$lines = is_file( $file ) ? array_map( 'trim', extract_from_markers( $file, 'WordPress' ) ) : array();
			if ( '' !== $expected && in_array( $expected, $lines, true ) ) {
				return array(
					'status' => 'htaccess',
					'info'   => 'Rebuilt ' . $count . ' rewrite rules and the WordPress block in ' . $file . ' (' . $expected . ').',
				);
			}
			return array(
				'status'  => 'htaccess-not-writable',
				'warning' => 'Pretty links need rewrite rules in ' . $file . ', but WordPress could not write that file. In wp-admin, open Settings → Permalinks and press Save Changes: WordPress then shows the lines to add to it.',
			);
		}
		if ( $is_iis7 && iis7_supports_permalinks() ) {
			return array(
				'status' => 'web.config',
				'info'   => 'Rebuilt ' . $count . ' rewrite rules and the WordPress rule in web.config.',
			);
		}
		return array(
			'status' => 'server',
			'info'   => 'Rebuilt ' . $count . ' rewrite rules. This web server does not use .htaccess, so pretty links rely on its own settings (on nginx, a try_files rule that falls back to index.php).',
		);
	}

	/**
	 * Writes the result to the job's log, and its warning, if any, to the job.
	 *
	 * @param string $job_id The job to report to, or an empty string for none.
	 * @param array  $result What the flush did, from describe().
	 */
	private static function report( $job_id, array $result ) {
		if ( '' === $job_id ) {
			return;
		}
		try {
			$job = Shipcove_Jobs::get( $job_id );
			if ( ! $job ) {
				return;
			}
			if ( ! empty( $result['warning'] ) ) {
				$st               = is_array( $job['state'] ) ? $job['state'] : array();
				$st['warnings']   = isset( $st['warnings'] ) && is_array( $st['warnings'] ) ? $st['warnings'] : array();
				$st['warnings'][] = $result['warning'];
				Shipcove_Jobs::update( $job_id, array( 'state' => $st ) );
				Shipcove_Jobs::log( $job_id, 'warning', $result['warning'] );
			} else {
				Shipcove_Jobs::log( $job_id, 'info', 'Permalinks: ' . $result['info'] );
			}
		} catch ( Throwable $e ) {
			unset( $e );
		}
	}
}
