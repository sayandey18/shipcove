<?php
/**
 * Secure Custom Fields setup: field groups are loaded from and saved to the
 * plugin's scf-json/ folder, so every field change shows up as a file change
 * in a pull request. Adds the Site settings options page and a "Page slug"
 * location rule, so field groups attach to the right page on any install.
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_Fields {

	public static function json_dir(): string {
		return SHIPCOVE_SITE_DIR . '/scf-json';
	}

	public static function init(): void {
		add_filter( 'acf/settings/load_json', array( __CLASS__, 'load_json' ) );
		add_filter( 'acf/settings/save_json', array( __CLASS__, 'save_json' ) );
		add_action( 'acf/init', array( __CLASS__, 'options_page' ) );
		add_action( 'acf/init', array( __CLASS__, 'location_rule' ) );
		add_action( 'admin_notices', array( __CLASS__, 'missing_scf_notice' ) );
	}

	public static function load_json( $paths ): array {
		$paths   = is_array( $paths ) ? $paths : array();
		$paths[] = self::json_dir();
		return $paths;
	}

	/** Saves only this plugin's groups (keys group_sc_*) here; others go where they did before. */
	public static function save_json( $path ) {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- SCF checks its own nonce before saving.
		$key = isset( $_POST['acf_field_group']['key'] ) ? sanitize_key( wp_unslash( $_POST['acf_field_group']['key'] ) ) : '';
		if ( str_starts_with( $key, 'group_sc_' ) ) {
			return self::json_dir();
		}
		return $path;
	}

	public static function options_page(): void {
		if ( function_exists( 'acf_add_options_page' ) ) {
			acf_add_options_page(
				array(
					'page_title'      => 'Site settings',
					'menu_title'      => 'Site settings',
					'menu_slug'       => 'shipcove-site-settings',
					'capability'      => 'edit_pages',
					'position'        => 20,
					'icon_url'        => 'dashicons-admin-site-alt3',
					'redirect'        => false,
					'update_button'   => 'Save settings',
					'updated_message' => 'Settings saved. The website updates within a minute.',
				)
			);
		}
	}

	public static function location_rule(): void {
		if ( function_exists( 'acf_register_location_type' ) && class_exists( 'ACF_Location' ) ) {
			require_once __DIR__ . '/class-location-page-slug.php';
			acf_register_location_type( 'Shipcove_Site_Location_Page_Slug' );
		}
	}

	public static function missing_scf_notice(): void {
		if ( ! function_exists( 'acf_add_options_page' ) && current_user_can( 'activate_plugins' ) ) {
			echo '<div class="notice notice-error"><p>Shipcove Site needs the Secure Custom Fields plugin. Install and activate it to edit the website’s content.</p></div>';
		}
	}
}
