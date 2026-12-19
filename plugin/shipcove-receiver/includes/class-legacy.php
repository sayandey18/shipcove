<?php
/**
 * Moving in from WPShip Receiver, the name this plugin had up to version 1.0.6.
 *
 * WordPress sees Shipcove Receiver as a new plugin (new folder), so nothing
 * of the old one carries over by itself. On activation, and then a little at
 * a time until it is done, this copies what the old plugin left on the site:
 *
 * - access keys (wpship_keys) and a pending permalink flush,
 * - its tables (deployment history, log, used nonces, rate-limit counters),
 * - its maintenance and job flags in wp-content,
 * - its stored packages and backups, from its data folder into this one.
 *
 * Nothing of the old plugin is changed or deleted: its options, tables, flags
 * and folder stay as they are, so it can still be switched back on. It is
 * deactivated (quietly, without running its own deactivation code, which would
 * delete its flags) so the two never answer at the same time.
 *
 * The old data folder is not reused: deleting WPShip Receiver from the Plugins
 * screen runs its uninstall, which deletes that folder. The one exception is a
 * site that sets WPSHIP_DATA_DIR and not SHIPCOVE_DATA_DIR: both plugins then
 * use the same folder, nothing is copied and the settings page says so.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Moves keys, history and backups over from WPShip Receiver, the plugin's old
 * name.
 */
class Shipcove_Legacy {

	const OPTION     = 'shipcove_legacy_migration';
	const OLD_PLUGIN = 'wpship-receiver/wpship-receiver.php';
	const OLD_TABLES = array( 'jobs', 'log', 'nonces', 'hits' );
	const PART       = '.migrating';

	/**
	 * Unix time after which a run stops and continues later.
	 *
	 * @var float|null
	 */
	private static $deadline = null;

	/**
	 * Whether WPShip Receiver's own code is loaded in this request (it was
	 * loaded before this plugin). Then it answers /wpship/v1 itself.
	 */
	public static function old_plugin_running() {
		return defined( 'SHIPCOVE_OLD_RECEIVER_LOADED' ) && SHIPCOVE_OLD_RECEIVER_LOADED;
	}

	/**
	 * The saved progress of the move.
	 *
	 * @return array
	 */
	public static function state() {
		$s = get_option( self::OPTION, array() );
		$s = is_array( $s ) ? $s : array();
		return array_merge(
			array(
				'status'   => 'new',   // One of new, running, done or nothing.
				'steps'    => array(), // Keys options, tables and flags, set to true when done.
				'copied'   => array(), // Keys jobs/<id> and backups/<id>, set to true.
				'pending'  => array(), // Same keys, still to copy.
				'shared'   => false,   // Both plugins use the same data folder.
				'problem'  => '',
				'finished' => 0,
			),
			$s
		);
	}

	/**
	 * Saves the progress of the move.
	 *
	 * @param array $s The progress, as state() returns it.
	 */
	private static function save( array $s ) {
		update_option( self::OPTION, $s, false );
	}

	/** Anything left by WPShip Receiver on this site? */
	public static function has_old_data() {
		if ( false !== get_option( 'wpship_keys', false ) || false !== get_option( 'wpship_data_dir', false ) ) {
			return true;
		}
		if ( is_file( WP_CONTENT_DIR . '/wpship-maintenance.flag' ) || is_file( WP_CONTENT_DIR . '/wpship-active.flag' ) ) {
			return true;
		}
		try {
			return Shipcove_DB::table_exists( Shipcove_DB::prefix() . 'wpship_jobs' );
		} catch ( Throwable $e ) {
			return false;
		}
	}

	/** Quietly deactivate WPShip Receiver, without running its deactivation code. */
	public static function deactivate_old_plugin() {
		if ( ! function_exists( 'is_plugin_active' ) ) {
			require_once ABSPATH . 'wp-admin/includes/plugin.php';
		}
		if ( is_plugin_active( self::OLD_PLUGIN ) ) {
			deactivate_plugins( self::OLD_PLUGIN, true );
			return true;
		}
		return false;
	}

	/**
	 * Copy what is left to copy, for at most $seconds. Safe to call again at
	 * any time: every step checks what is already there.
	 *
	 * @param int $seconds Time budget.
	 * @return array The saved progress afterwards.
	 */
	public static function migrate( $seconds = 10 ) {
		$s = self::state();
		if ( in_array( $s['status'], array( 'done', 'nothing' ), true ) ) {
			return $s;
		}
		if ( 'new' === $s['status'] && ! self::has_old_data() ) {
			$s['status']   = 'nothing';
			$s['finished'] = time();
			self::save( $s );
			return $s;
		}
		self::$deadline = microtime( true ) + max( 1, (int) $seconds );
		$s['status']    = 'running';
		$s['problem']   = '';

		try {
			if ( empty( $s['steps']['options'] ) ) {
				self::copy_options();
				$s['steps']['options'] = true;
				self::save( $s );
			}
			if ( empty( $s['steps']['tables'] ) ) {
				self::copy_tables();
				$s['steps']['tables'] = true;
				self::save( $s );
			}
			if ( empty( $s['steps']['flags'] ) ) {
				self::copy_flags();
				$s['steps']['flags'] = true;
				self::save( $s );
			}
			$s = self::copy_files( $s );
		} catch ( Throwable $e ) {
			$s['problem'] = substr( $e->getMessage(), 0, 300 );
		}

		if ( '' === $s['problem'] && empty( $s['pending'] ) && ! empty( $s['steps']['files'] ) ) {
			$s['status']   = 'done';
			$s['finished'] = time();
		}
		self::save( $s );
		return $s;
	}

	/** Access keys and a pending permalink flush. Keys already in Shipcove win. */
	private static function copy_options() {
		$old = get_option( 'wpship_keys', array() );
		if ( is_array( $old ) && $old ) {
			$new    = Shipcove_Keys::all();
			$merged = $new + $old; // Same format; a key id in both keeps Shipcove's.
			if ( $merged !== $new ) {
				update_option( Shipcove_Keys::OPTION, $merged, false );
			}
		}
		$flush = get_option( 'wpship_flush_rewrite', false );
		if ( false !== $flush && false === get_option( 'shipcove_flush_rewrite', false ) ) {
			update_option( 'shipcove_flush_rewrite', $flush, false );
		}
	}

	/** Rows of the old tables into the new ones, keeping their ids (rows already there are kept). */
	private static function copy_tables() {
		Shipcove_DB::install();
		$p = Shipcove_DB::prefix();
		foreach ( self::OLD_TABLES as $t ) {
			$old = $p . 'wpship_' . $t;
			$new = Shipcove_DB::table( $t );
			if ( ! Shipcove_DB::table_exists( $old ) || ! Shipcove_DB::table_exists( $new ) ) {
				continue;
			}
			$cols = array_values( array_intersect( self::columns( $new ), self::columns( $old ) ) );
			if ( ! $cols ) {
				continue;
			}
			$list = implode( ', ', array_map( array( 'Shipcove_DB', 'ident' ), $cols ) );
			Shipcove_DB::q( 'INSERT IGNORE INTO ' . Shipcove_DB::ident( $new ) . " ({$list}) SELECT {$list} FROM " . Shipcove_DB::ident( $old ) );
		}
	}

	/**
	 * A table's column names.
	 *
	 * @param string $table The table.
	 * @return string[]
	 */
	private static function columns( $table ) {
		$cols = array();
		foreach ( Shipcove_DB::rows( 'SHOW COLUMNS FROM ' . Shipcove_DB::ident( $table ) ) as $row ) {
			$cols[] = (string) $row['Field'];
		}
		return $cols;
	}

	/** A deployment that was running under the old plugin keeps the site in maintenance mode. */
	private static function copy_flags() {
		$old = WP_CONTENT_DIR . '/wpship-maintenance.flag';
		if ( is_file( $old ) && ! is_file( Shipcove_Maintenance::flag_file() ) ) {
			@file_put_contents( Shipcove_Maintenance::flag_file(), (string) @file_get_contents( $old ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions -- Copies a small local flag file, as Shipcove_Maintenance writes it.
		}
		if ( is_file( WP_CONTENT_DIR . '/wpship-active.flag' ) && ! is_file( Shipcove_Maintenance::active_file() ) ) {
			Shipcove_Maintenance::mark_job_active( true ); // Names this plugin, not the old one.
		}
	}

	/** The data folder WPShip Receiver used, or '' when there is none. */
	public static function old_data_dir() {
		$dir = defined( 'WPSHIP_DATA_DIR' ) && WPSHIP_DATA_DIR ? WPSHIP_DATA_DIR : get_option( 'wpship_data_dir', '' );
		$dir = is_string( $dir ) ? untrailingslashit( $dir ) : '';
		return '' !== $dir && is_dir( $dir ) ? $dir : '';
	}

	/**
	 * Whether two paths are the same folder.
	 *
	 * @param string $a A path.
	 * @param string $b Another path.
	 * @return bool
	 */
	public static function same_dir( $a, $b ) {
		$ra = @realpath( $a ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		$rb = @realpath( $b ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		return false !== $ra && false !== $rb && $ra === $rb;
	}

	/**
	 * Copy jobs/<id> and backups/<id> from the old data folder. Each one goes
	 * to <id>.migrating first and is renamed when complete, so a half-copied
	 * backup is never used. Stops at the deadline and goes on next time.
	 *
	 * @param array $s The progress, as state() returns it.
	 */
	private static function copy_files( array $s ) {
		$old = self::old_data_dir();
		if ( '' === $old ) {
			$s['steps']['files'] = true;
			$s['pending']        = array();
			return $s;
		}
		$new = Shipcove_Storage::data_dir();
		if ( self::same_dir( $old, $new ) ) {
			$s['shared']         = true;
			$s['steps']['files'] = true;
			$s['pending']        = array();
			return $s;
		}
		if ( empty( $s['steps']['listed'] ) ) {
			$s['pending'] = array();
			foreach ( array( 'jobs', 'backups' ) as $sub ) {
				foreach ( (array) @scandir( $old . '/' . $sub ) as $id ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
					if ( Shipcove_Util::is_id( (string) $id ) && is_dir( $old . '/' . $sub . '/' . $id ) ) {
						$s['pending'][] = $sub . '/' . $id;
					}
				}
			}
			$s['steps']['listed'] = true;
			self::save( $s );
		}
		while ( $s['pending'] ) {
			$item = $s['pending'][0];
			$src  = $old . '/' . $item;
			$dst  = $new . '/' . $item;
			if ( is_dir( $src ) && ! is_dir( $dst ) ) {
				$need = self::size( $src );
				$free = Shipcove_Storage::disk_free();
				if ( null !== $free && $need > $free - 104857600 ) {
					$s['problem'] = sprintf( 'Not enough disk space to copy %s from WPShip Receiver (needs %s).', $item, Shipcove_Util::human_bytes( $need ) );
					return $s;
				}
				if ( ! self::copy_tree( $src, $dst . self::PART ) ) {
					return $s; // Out of time, or a file could not be copied: go on next time.
				}
				if ( ! @rename( $dst . self::PART, $dst ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions.rename_rename -- One-step rename of a finished copy, as in Shipcove_Storage.
					$s['problem'] = 'Could not finish copying ' . $item . ' from WPShip Receiver.';
					return $s;
				}
			}
			array_shift( $s['pending'] );
			$s['copied'][ $item ] = true;
			self::save( $s );
		}
		$s['steps']['files'] = true;
		return $s;
	}

	/**
	 * Whether this run has passed its deadline.
	 *
	 * @return bool
	 */
	private static function out_of_time() {
		return null !== self::$deadline && microtime( true ) > self::$deadline;
	}

	/**
	 * Copy a folder, skipping files already copied whole. Symbolic links are left
	 * out, as in backups.
	 *
	 * @param string $src The folder to copy.
	 * @param string $dst Where to put the copy.
	 */
	private static function copy_tree( $src, $dst ) {
		if ( is_link( $src ) ) {
			return true;
		}
		if ( is_file( $src ) ) {
			if ( is_file( $dst ) && filesize( $dst ) === filesize( $src ) ) {
				return true;
			}
			if ( self::out_of_time() ) {
				return false;
			}
			$tmp = $dst . '.part';
			if ( ! @copy( $src, $tmp ) || ! @rename( $tmp, $dst ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions.rename_rename -- One-step rename of a finished copy, as in Shipcove_Storage.
				wp_delete_file( $tmp );
				return false;
			}
			return true;
		}
		if ( ! is_dir( $dst ) && ! wp_mkdir_p( $dst ) ) {
			return false;
		}
		foreach ( (array) @scandir( $src ) as $item ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			if ( '.' === $item || '..' === $item || '' === (string) $item ) {
				continue;
			}
			if ( ! self::copy_tree( $src . '/' . $item, $dst . '/' . $item ) ) {
				return false;
			}
		}
		return true;
	}

	/**
	 * The size of a file, or of the files in a folder, in bytes. Symbolic links
	 * count as 0.
	 *
	 * @param string $path The file or folder.
	 * @return int
	 */
	private static function size( $path ) {
		if ( is_link( $path ) ) {
			return 0;
		}
		if ( is_file( $path ) ) {
			return (int) @filesize( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
		$total = 0;
		foreach ( (array) @scandir( $path ) as $item ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			if ( '.' !== $item && '..' !== $item && '' !== (string) $item ) {
				$total += self::size( $path . '/' . $item );
			}
		}
		return $total;
	}

	/**
	 * Whether the backup of this job is still being copied from WPShip Receiver.
	 *
	 * @param string $id The job id.
	 */
	public static function backup_pending( $id ) {
		$s = self::state();
		return in_array( 'backups/' . $id, $s['pending'], true ) || ( 'running' === $s['status'] && empty( $s['steps']['listed'] ) && is_dir( self::old_data_dir() . '/backups/' . $id ) );
	}

	/** In wp-admin, go on copying for a few seconds per screen until done. */
	public static function admin_tick() {
		if ( ( function_exists( 'wp_doing_ajax' ) && wp_doing_ajax() ) || ! current_user_can( 'manage_options' ) ) {
			return;
		}
		if ( is_file( Shipcove_Maintenance::active_file() ) ) {
			return; // Not while a deployment runs.
		}
		$s = self::state();
		if ( ! in_array( $s['status'], array( 'done', 'nothing' ), true ) ) {
			self::migrate( 8 );
		}
	}

	/** One line for the settings page, or '' when there is nothing to say. */
	public static function summary() {
		$s = self::state();
		if ( $s['shared'] ) {
			return __( 'Shipcove uses the same data folder as WPShip Receiver because wp-config.php sets WPSHIP_DATA_DIR. Before you delete WPShip Receiver, set SHIPCOVE_DATA_DIR to a new folder: deleting WPShip Receiver deletes its data folder.', 'shipcove-receiver' );
		}
		if ( '' !== $s['problem'] ) {
			return sprintf( /* translators: %s: what went wrong */ __( 'Copying from WPShip Receiver stopped: %s It continues when you open this page again.', 'shipcove-receiver' ), $s['problem'] );
		}
		if ( 'running' === $s['status'] ) {
			return sprintf( /* translators: %d: number of folders */ _n( 'Copying backups from WPShip Receiver: %d folder left.', 'Copying backups from WPShip Receiver: %d folders left.', count( $s['pending'] ), 'shipcove-receiver' ), count( $s['pending'] ) );
		}
		if ( 'done' === $s['status'] && time() - (int) $s['finished'] < 30 * DAY_IN_SECONDS ) {
			return __( 'Access keys, history and backups were copied from WPShip Receiver, which has been deactivated. Its own data was left as it was; delete WPShip Receiver from the Plugins screen when you no longer need it.', 'shipcove-receiver' );
		}
		return '';
	}
}
