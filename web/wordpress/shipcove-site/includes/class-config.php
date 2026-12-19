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

	const PLACEMENTS = array(
		'home-features'   => 'Home: feature tiles',
		'home-steps'      => 'Home: setup steps',
		'home-security'   => 'Home: security items',
		'download-builds' => 'Download: app builds',
		'about-promises'  => 'About: promises',
		'contact-ways'    => 'Contact: ways to reach us',
		'privacy-storage' => 'Privacy: where data is kept',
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
