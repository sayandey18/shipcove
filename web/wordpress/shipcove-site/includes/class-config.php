<?php
/**
 * Reads the plugin's settings from wp-config.php constants.
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_Config {

	/** The page slugs the Next.js site has, and their paths there. */
	const PAGES = array(
		'home'     => '/',
		'download' => '/download',
		'about'    => '/about',
		'contact'  => '/contact',
		'privacy'  => '/privacy',
	);

	/**
	 * Cards are SCF repeaters on each page. Maps the old card placement slug to
	 * the page that holds the repeater and the repeater field name.
	 */
	const REPEATERS = array(
		'home-features'   => array(
			'page'  => 'home',
			'field' => 'features',
		),
		'home-steps'      => array(
			'page'  => 'home',
			'field' => 'steps',
		),
		'home-security'   => array(
			'page'  => 'home',
			'field' => 'security_items',
		),
		'download-builds' => array(
			'page'  => 'download',
			'field' => 'builds',
		),
		'about-promises'  => array(
			'page'  => 'about',
			'field' => 'promises',
		),
		'contact-ways'    => array(
			'page'  => 'contact',
			'field' => 'ways',
		),
		'privacy-storage' => array(
			'page'  => 'privacy',
			'field' => 'storage',
		),
	);

	private static function constant( string $name ): string {
		return defined( $name ) ? trim( (string) constant( $name ) ) : '';
	}

	public static function frontend_url(): string {
		return untrailingslashit( self::constant( 'SHIPCOVE_SITE_FRONTEND_URL' ) );
	}

	public static function webhook_url(): string {
		$url = self::constant( 'SHIPCOVE_SITE_WEBHOOK_URL' );
		if ( '' === $url && '' !== self::frontend_url() ) {
			$url = self::frontend_url() . '/api/revalidate';
		}
		return $url;
	}

	public static function revalidate_secret(): string {
		return self::constant( 'SHIPCOVE_SITE_REVALIDATE_SECRET' );
	}

	public static function preview_secret(): string {
		return self::constant( 'SHIPCOVE_SITE_PREVIEW_SECRET' );
	}

	public static function forward_secret(): string {
		return self::constant( 'SHIPCOVE_SITE_FORWARD_SECRET' );
	}

	/** The Next.js path for a page slug, or null for pages the site doesn't have. */
	public static function path_for_slug( string $slug ): ?string {
		return self::PAGES[ $slug ] ?? null;
	}

	/** HMAC-SHA256 over "timestamp.payload", the format lib/signature.ts checks. */
	public static function sign( string $secret, string $timestamp, string $payload ): string {
		return hash_hmac( 'sha256', $timestamp . '.' . $payload, $secret );
	}
}
