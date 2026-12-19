<?php
/**
 * Headless mode, after next-wp's headless theme (as a plugin, so it survives a
 * theme change): visitors to WordPress's own front end are sent to the
 * matching page of the Next.js site. Admin, login, REST, cron and AJAX keep
 * working. Also hardens what anonymous visitors can reach.
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_Headless {

	/** REST routes anonymous visitors may use: the site's own, pages, and the contact form. */
	const PUBLIC_REST = array(
		'#^/shipcove-site/v1/#',
		'#^/wp/v2/pages/?$#',
		'#^/contact-form-7/v1/contact-forms/\d+/feedback(/schema)?$#',
	);

	public static function init(): void {
		add_action( 'template_redirect', array( __CLASS__, 'redirect_front_end' ), 0 );
		add_filter( 'xmlrpc_enabled', '__return_false' );
		add_filter( 'xmlrpc_methods', '__return_empty_array' );
		add_filter( 'rest_authentication_errors', array( __CLASS__, 'limit_anonymous_rest' ), 99 );
		add_filter( 'rest_endpoints', array( __CLASS__, 'hide_users' ) );
		add_filter( 'rest_post_dispatch', array( __CLASS__, 'no_store' ), 10, 3 );
		// Feeds, emoji, embeds and the generator tag are front-end features the site doesn't use.
		remove_action( 'wp_head', 'wp_generator' );
		remove_action( 'wp_head', 'print_emoji_detection_script', 7 );
		remove_action( 'wp_print_styles', 'print_emoji_styles' );
		add_action( 'do_feed', array( __CLASS__, 'redirect_front_end' ), 1 );
		add_filter( 'wp_sitemaps_enabled', '__return_false' );
	}

	/** Sends front-end visits to the Next.js site, keeping the path for the website's pages. */
	public static function redirect_front_end(): void {
		$frontend = Shipcove_Site_Config::frontend_url();
		if ( '' === $frontend || is_admin() || wp_doing_ajax() || wp_doing_cron() || ( defined( 'REST_REQUEST' ) && REST_REQUEST ) ) {
			return;
		}
		if ( is_preview() && current_user_can( 'edit_posts' ) ) {
			return; // Shipcove_Site_Preview sends the preview button to the site itself.
		}
		$path = '/';
		if ( is_page() ) {
			$page = get_queried_object();
			$path = ( $page instanceof WP_Post ? Shipcove_Site_Config::path_for_slug( $page->post_name ) : null ) ?? '/';
		}
		wp_redirect( $frontend . $path, 301, 'Shipcove Site' ); // phpcs:ignore WordPress.Security.SafeRedirect.wp_redirect_wp_redirect -- the front end is a different host by design.
		exit;
	}

	/** Anonymous requests may only read the routes the website needs. Signed-in users are unaffected. */
	public static function limit_anonymous_rest( $result ) {
		if ( null !== $result || is_user_logged_in() ) {
			return $result;
		}
		$route = self::current_route();
		if ( '' === $route || '/' === $route ) {
			return new WP_Error( 'rest_forbidden', 'Not available.', array( 'status' => 401 ) );
		}
		foreach ( self::PUBLIC_REST as $pattern ) {
			if ( preg_match( $pattern, $route ) ) {
				return $result;
			}
		}
		return new WP_Error( 'rest_forbidden', 'Not available.', array( 'status' => 401 ) );
	}

	private static function current_route(): string {
		global $wp;
		$route = '';
		if ( isset( $wp->query_vars['rest_route'] ) ) {
			$route = (string) $wp->query_vars['rest_route'];
		} elseif ( isset( $_GET['rest_route'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
			$route = sanitize_text_field( wp_unslash( $_GET['rest_route'] ) ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		}
		return '/' . ltrim( untrailingslashit( $route ), '/' );
	}

	/** Never list user accounts to anonymous visitors. */
	public static function hide_users( array $endpoints ): array {
		if ( ! is_user_logged_in() ) {
			foreach ( array_keys( $endpoints ) as $route ) {
				if ( str_starts_with( $route, '/wp/v2/users' ) ) {
					unset( $endpoints[ $route ] );
				}
			}
		}
		return $endpoints;
	}

	/**
	 * The Next.js site caches content itself and clears it on change, so an
	 * edge cache in front of WordPress (Rocket.net's CDN) must not keep old answers.
	 */
	public static function no_store( $response, $server, $request ) {
		if ( $response instanceof WP_REST_Response && $request instanceof WP_REST_Request ) {
			$route = $request->get_route();
			if ( str_starts_with( $route, '/shipcove-site/' ) || str_starts_with( $route, '/wp/v2/pages' ) || str_starts_with( $route, '/contact-form-7/' ) ) {
				$response->header( 'Cache-Control', 'no-store, max-age=0' );
				$response->header( 'CDN-Cache-Control', 'no-store' );
			}
		}
		return $response;
	}
}
