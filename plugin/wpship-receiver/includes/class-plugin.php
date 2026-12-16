<?php
/**
 * Bootstrap, activation and upgrades.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class WPShip_Plugin {

	public static function boot() {
		WPShip_Maintenance::maybe_block();
		WPShip_Permalinks::init();
		add_action( 'rest_api_init', array( 'WPShip_REST', 'register' ) );
		add_action( 'plugins_loaded', array( __CLASS__, 'maybe_upgrade' ) );
		add_action( 'wpship_daily_cleanup', array( __CLASS__, 'daily_cleanup' ) );
		if ( is_admin() ) {
			add_action( 'admin_init', array( 'WPShip_Maintenance', 'refresh_guard' ) );
			WPShip_Admin::init();
		}
	}

	public static function activate() {
		if ( is_multisite() ) {
			deactivate_plugins( plugin_basename( WPSHIP_RECEIVER_FILE ) );
			wp_die( esc_html__( 'WPShip Receiver does not support WordPress Multisite.', 'wpship-receiver' ) );
		}
		WPShip_DB::install();
		try {
			WPShip_Storage::data_dir();
		} catch ( Throwable $e ) {
			unset( $e ); // Shown on the settings page.
		}
		WPShip_Maintenance::install_guard();
		if ( ! wp_next_scheduled( 'wpship_daily_cleanup' ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', 'wpship_daily_cleanup' );
		}
	}

	public static function deactivate() {
		WPShip_Maintenance::remove_guard();
		WPShip_Maintenance::disable();
		WPShip_Maintenance::mark_job_active( false );
		wp_clear_scheduled_hook( 'wpship_daily_cleanup' );
	}

	public static function maybe_upgrade() {
		if ( get_option( 'wpship_db_version' ) !== WPSHIP_RECEIVER_VERSION ) {
			WPShip_DB::install();
			WPShip_Maintenance::install_guard();
		}
	}

	public static function daily_cleanup() {
		try {
			WPShip_Jobs::active(); // Cancels idle uploads.
			WPShip_Runner::prune();
		} catch ( Throwable $e ) {
			unset( $e );
		}
	}
}
