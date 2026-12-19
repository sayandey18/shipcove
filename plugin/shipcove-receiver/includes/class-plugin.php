<?php
/**
 * Bootstrap, activation and upgrades.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Starts the plugin and handles activation, deactivation and upgrades.
 */
class Shipcove_Plugin {

	/**
	 * Hooks the plugin into WordPress.
	 */
	public static function boot() {
		Shipcove_Maintenance::maybe_block();
		Shipcove_Permalinks::init();
		add_action( 'rest_api_init', array( 'Shipcove_REST', 'register' ) );
		add_action( 'plugins_loaded', array( __CLASS__, 'maybe_upgrade' ) );
		add_action( 'shipcove_daily_cleanup', array( __CLASS__, 'daily_cleanup' ) );
		if ( is_admin() ) {
			add_action( 'admin_init', array( 'Shipcove_Maintenance', 'refresh_guard' ) );
			add_action( 'admin_init', array( 'Shipcove_Legacy', 'admin_tick' ) );
			Shipcove_Admin::init();
		}
	}

	/**
	 * On activation: creates the tables and data folder, installs the maintenance
	 * guard, moves data in from WPShip and schedules the daily clean-up.
	 */
	public static function activate() {
		if ( is_multisite() ) {
			deactivate_plugins( plugin_basename( SHIPCOVE_RECEIVER_FILE ) );
			wp_die( esc_html__( 'Shipcove Receiver does not support WordPress Multisite.', 'shipcove-receiver' ) );
		}
		Shipcove_DB::install();
		try {
			Shipcove_Storage::data_dir();
		} catch ( Throwable $e ) {
			unset( $e ); // Shown on the settings page.
		}
		Shipcove_Maintenance::install_guard();
		// Moving in from WPShip Receiver (this plugin's old name): switch it off
		// and copy its keys, history and backups. Nothing of it is deleted.
		try {
			Shipcove_Legacy::deactivate_old_plugin();
			Shipcove_Legacy::migrate( 20 );
		} catch ( Throwable $e ) {
			unset( $e ); // Retried from wp-admin; shown on the settings page.
		}
		if ( ! wp_next_scheduled( 'shipcove_daily_cleanup' ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', 'shipcove_daily_cleanup' );
		}
	}

	/**
	 * Removes the maintenance guard, turns maintenance mode off and clears the
	 * daily clean-up.
	 */
	public static function deactivate() {
		Shipcove_Maintenance::remove_guard();
		Shipcove_Maintenance::disable();
		Shipcove_Maintenance::mark_job_active( false );
		wp_clear_scheduled_hook( 'shipcove_daily_cleanup' );
	}

	/**
	 * Updates the tables and the maintenance guard after the plugin was updated.
	 */
	public static function maybe_upgrade() {
		if ( get_option( 'shipcove_db_version' ) !== SHIPCOVE_RECEIVER_VERSION ) {
			Shipcove_DB::install();
			Shipcove_Maintenance::install_guard();
		}
	}

	/**
	 * Cancels idle uploads, removes old backups and finishes moving data from
	 * WPShip.
	 */
	public static function daily_cleanup() {
		try {
			Shipcove_Jobs::active(); // Cancels idle uploads.
			Shipcove_Runner::prune();
			if ( ! is_file( Shipcove_Maintenance::active_file() ) ) {
				Shipcove_Legacy::migrate( 60 );
			}
		} catch ( Throwable $e ) {
			unset( $e );
		}
	}
}
