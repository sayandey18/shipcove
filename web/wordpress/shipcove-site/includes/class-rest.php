<?php
/**
 * The site's own read-only REST routes under shipcove-site/v1. They return
 * only fields meant for the public website, already in the shape the Next.js
 * site expects (web/src/content/types.ts).
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_Rest {

	const NS = 'shipcove-site/v1';

	const SETTINGS_FIELDS = array(
		'site_name', 'description', 'announcement_badge', 'announcement_text', 'announcement_url', 'github_url', 'docs_url',
		'releases_url', 'issues_url', 'security_url', 'contact_email', 'privacy_email', 'copyright_holder', 'footer_note',
		'download_label', 'contact_form_id', 'default_share_image',
	);

	public static function init(): void {
		add_action( 'rest_api_init', array( __CLASS__, 'routes' ) );
	}

	public static function routes(): void {
		$public = array(
			'methods'             => WP_REST_Server::READABLE,
			'permission_callback' => '__return_true',
		);
		register_rest_route( self::NS, '/settings', $public + array( 'callback' => array( __CLASS__, 'settings' ) ) );
		register_rest_route( self::NS, '/menus', $public + array( 'callback' => array( __CLASS__, 'menus' ) ) );
		register_rest_route(
			self::NS,
			'/cards',
			$public + array(
				'callback' => array( __CLASS__, 'cards' ),
				'args'     => array(
					'placement' => array(
						'required'          => true,
						'type'              => 'string',
						'validate_callback' => static fn( $v ) => is_string( $v ) && (bool) preg_match( '/^[a-z0-9-]{1,64}$/', $v ),
					),
				),
			)
		);
		register_rest_route( self::NS, '/faqs', $public + array( 'callback' => array( __CLASS__, 'faqs' ) ) );
		register_rest_route( self::NS, '/people', $public + array( 'callback' => array( __CLASS__, 'people' ) ) );
	}

	/** Field value as the site wants it: images as {url,width,height,alt}, nothing else that isn't plain data. */
	private static function field( string $name, $post_id ) {
		if ( ! function_exists( 'get_field' ) ) {
			return null;
		}
		$value = get_field( $name, $post_id );
		if ( is_array( $value ) && isset( $value['url'], $value['width'], $value['height'] ) ) {
			return array(
				'url'    => (string) $value['url'],
				'width'  => (int) $value['width'],
				'height' => (int) $value['height'],
				'alt'    => (string) ( $value['alt'] ?? '' ),
			);
		}
		return $value;
	}

	public static function settings(): WP_REST_Response {
		$out = array();
		foreach ( self::SETTINGS_FIELDS as $name ) {
			$out[ $name ] = self::field( $name, 'option' );
		}
		return new WP_REST_Response( $out );
	}

	/** Turns a menu item's link into a site path when it points to one of the website's pages. */
	private static function item_url( WP_Post $item ): string {
		if ( 'post_type' === $item->type && 'page' === $item->object ) {
			$page = get_post( (int) $item->object_id );
			$path = $page ? Shipcove_Site_Config::path_for_slug( $page->post_name ) : null;
			if ( null !== $path ) {
				return $path;
			}
		}
		return (string) $item->url;
	}

	private static function menu_items( string $location ): array {
		$locations = get_nav_menu_locations();
		if ( empty( $locations[ $location ] ) ) {
			return array();
		}
		$items = wp_get_nav_menu_items( $locations[ $location ] );
		return is_array( $items ) ? $items : array();
	}

	public static function menus(): WP_REST_Response {
		$primary = array();
		foreach ( self::menu_items( 'primary' ) as $item ) {
			if ( 0 === (int) $item->menu_item_parent ) {
				$primary[] = array( 'label' => $item->title, 'url' => self::item_url( $item ) );
			}
		}
		// Footer: top-level items are the column titles, their children the links.
		$footer = array();
		$index  = array();
		$items  = self::menu_items( 'footer' );
		foreach ( $items as $item ) {
			if ( 0 === (int) $item->menu_item_parent ) {
				$index[ $item->ID ] = count( $footer );
				$footer[]           = array( 'title' => $item->title, 'items' => array() );
			}
		}
		foreach ( $items as $item ) {
			$parent = (int) $item->menu_item_parent;
			if ( $parent && isset( $index[ $parent ] ) ) {
				$footer[ $index[ $parent ] ]['items'][] = array( 'label' => $item->title, 'url' => self::item_url( $item ) );
			}
		}
		return new WP_REST_Response(
			array(
				'primary' => $primary ? $primary : null,
				'footer'  => $footer ? $footer : null,
			)
		);
	}

	private static function posts( string $type, array $extra = array() ): array {
		return get_posts(
			$extra + array(
				'post_type'        => $type,
				'post_status'      => self::statuses(),
				'numberposts'      => 100,
				'orderby'          => array( 'menu_order' => 'ASC', 'ID' => 'ASC' ),
				'suppress_filters' => false,
			)
		);
	}

	/** Drafts only for signed-in editors (the website's preview uses an application password). */
	private static function statuses(): array {
		return current_user_can( 'edit_pages' ) && ! empty( $_GET['preview'] ) ? array( 'publish', 'draft', 'pending', 'future' ) : array( 'publish' ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended
	}

	public static function cards( WP_REST_Request $request ): WP_REST_Response {
		$posts = self::posts(
			'sc_card',
			array(
				'tax_query' => array( // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_tax_query
					array(
						'taxonomy' => 'sc_placement',
						'field'    => 'slug',
						'terms'    => $request['placement'],
					),
				),
			)
		);
		$out = array();
		foreach ( $posts as $post ) {
			$out[] = array(
				'title'      => html_entity_decode( get_the_title( $post ), ENT_QUOTES ),
				'body'       => self::field( 'body', $post->ID ),
				'icon'       => self::field( 'icon', $post->ID ),
				'visual'     => self::field( 'visual', $post->ID ),
				'badge'      => self::field( 'badge', $post->ID ),
				'link_label' => self::field( 'link_label', $post->ID ),
				'link_url'   => self::field( 'link_url', $post->ID ),
			);
		}
		return new WP_REST_Response( $out );
	}

	public static function faqs(): WP_REST_Response {
		$out = array();
		foreach ( self::posts( 'sc_faq' ) as $post ) {
			$out[] = array(
				'question' => html_entity_decode( get_the_title( $post ), ENT_QUOTES ),
				'answer'   => self::field( 'answer', $post->ID ),
			);
		}
		return new WP_REST_Response( $out );
	}

	public static function people(): WP_REST_Response {
		$out = array();
		foreach ( self::posts( 'sc_person' ) as $post ) {
			$out[] = array(
				'name'       => html_entity_decode( get_the_title( $post ), ENT_QUOTES ),
				'role'       => self::field( 'role', $post->ID ),
				'bio'        => self::field( 'bio', $post->ID ),
				'github_url' => self::field( 'github_url', $post->ID ),
				'photo'      => self::field( 'photo', $post->ID ),
			);
		}
		return new WP_REST_Response( $out );
	}
}
