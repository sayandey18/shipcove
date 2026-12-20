<?php
/**
 * Secure Custom Fields setup. The plugin's scf-json/ folder and the database
 * stay in step by themselves:
 * - every field group saved in wp-admin is written to scf-json/, so a field
 *   change shows up as a file change in a pull request;
 * - field groups in scf-json/ that are new or newer than the database copy are
 *   imported when an administrator opens wp-admin (and by `wp shipcove-site
 *   seed`), so a fresh install lists them without SCF's manual "Sync" step.
 * Also adds the Site settings options page and a "Page slug" location rule, so
 * field groups attach to the right page on any install.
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
		add_action( 'admin_init', array( __CLASS__, 'maybe_sync' ) );
	}

	public static function load_json( $paths ): array {
		$paths   = is_array( $paths ) ? $paths : array();
		$paths[] = self::json_dir();
		return $paths;
	}

	/** This WordPress only serves the website, so every field group is saved to scf-json/. */
	public static function save_json( $path ): string {
		unset( $path );
		return self::json_dir();
	}

	/** Runs the import below once per change to scf-json/, for administrators only. */
	public static function maybe_sync(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$stamp = self::json_stamp();
		if ( get_option( 'shipcove_site_scf_json_stamp' ) === $stamp ) {
			return;
		}
		self::sync();
		update_option( 'shipcove_site_scf_json_stamp', $stamp, false );
	}

	/**
	 * Imports field groups from scf-json/ that are missing from the database or
	 * newer there, as SCF's own "Sync" button does. Returns the synced keys.
	 *
	 * @return string[]
	 */
	public static function sync(): array {
		if ( ! function_exists( 'acf_get_local_json_files' ) || ! function_exists( 'acf_import_internal_post_type' ) ) {
			return array();
		}
		$files = acf_get_local_json_files( 'acf-field-group' );
		if ( ! $files ) {
			return array();
		}
		$synced  = array();
		$setting = acf_get_setting( 'json' );
		// Don't write the files back while importing them.
		acf_update_setting( 'json', false );
		foreach ( acf_get_internal_post_type_posts( 'acf-field-group' ) as $group ) {
			$key = (string) ( $group['key'] ?? '' );
			if ( 'json' !== acf_maybe_get( $group, 'local' ) || empty( $files[ $key ] ) || ! str_starts_with( $files[ $key ], self::json_dir() ) ) {
				continue;
			}
			$modified = (int) acf_maybe_get( $group, 'modified' );
			if ( $group['ID'] && $modified <= (int) get_post_modified_time( 'U', true, $group['ID'] ) ) {
				continue;
			}
			$local = json_decode( (string) file_get_contents( $files[ $key ] ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
			if ( ! is_array( $local ) ) {
				continue;
			}
			$local['ID'] = $group['ID'];
			acf_skip_internal_post_sanitization( 'acf_import_internal_post_type', $local, 'acf-field-group' );
			$synced[] = $key;
		}
		acf_update_setting( 'json', $setting );
		return $synced;
	}

	/** Changes whenever a file in scf-json/ is added, removed or edited. */
	private static function json_stamp(): string {
		$parts = array();
		foreach ( glob( self::json_dir() . '/*.json' ) ?: array() as $file ) {
			$parts[] = basename( $file ) . ':' . filemtime( $file ) . ':' . filesize( $file );
		}
		return md5( implode( '|', $parts ) );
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
