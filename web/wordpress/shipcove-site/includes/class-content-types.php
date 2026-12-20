<?php
/**
 * Content types: cards (with a placement), FAQs and people. Pages are core
 * pages, one per route of the Next.js site.
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_Content_Types {

	public static function init(): void {
		add_action( 'init', array( __CLASS__, 'register' ) );
	}

	public static function register(): void {
		register_nav_menus(
			array(
				'primary' => 'Website header',
				'footer'  => 'Website footer (top items are column titles)',
			)
		);

		$common = array(
			'public'              => false,
			'show_ui'             => true,
			'show_in_rest'        => true,
			'exclude_from_search' => true,
			'publicly_queryable'  => false,
			'has_archive'         => false,
			'rewrite'             => false,
			'hierarchical'        => false,
			'supports'            => array( 'title', 'page-attributes', 'revisions' ),
			'capability_type'     => 'page',
			'map_meta_cap'        => true,
		);

		register_post_type(
			'sc_card',
			$common + array(
				'labels'    => self::labels( 'Card', 'Cards' ),
				'menu_icon' => 'dashicons-grid-view',
				'menu_position' => 21,
				'description' => 'Feature tiles, steps, security items, promises, ways to reach us and other cards on the website.',
			)
		);
		register_post_type(
			'sc_faq',
			$common + array(
				'labels'    => self::labels( 'Question', 'FAQs' ),
				'menu_icon' => 'dashicons-editor-help',
				'menu_position' => 22,
			)
		);
		register_post_type(
			'sc_person',
			$common + array(
				'labels'    => self::labels( 'Person', 'People' ),
				'menu_icon' => 'dashicons-groups',
				'menu_position' => 23,
				'description' => 'Maintainers shown on the About page.',
			)
		);

		register_taxonomy(
			'sc_placement',
			'sc_card',
			array(
				'labels'            => array(
					'name'          => 'Placements',
					'singular_name' => 'Placement',
				),
				'public'            => false,
				'show_ui'           => true,
				'show_in_rest'      => true,
				'show_admin_column' => true,
				'hierarchical'      => true,
				'rewrite'           => false,
				'capabilities'      => array(
					'manage_terms' => 'manage_options',
					'edit_terms'   => 'manage_options',
					'delete_terms' => 'manage_options',
					'assign_terms' => 'edit_pages',
				),
			)
		);
	}

	private static function labels( string $one, string $many ): array {
		return array(
			'name'          => $many,
			'singular_name' => $one,
			'add_new_item'  => "Add $one",
			'edit_item'     => "Edit $one",
			'new_item'      => "New $one",
			'view_item'     => "View $one",
			'search_items'  => "Search $many",
			'all_items'     => "All $many",
			'menu_name'     => $many,
		);
	}

	/** Creates the placements on activation, so editors only pick from them. */
	public static function activate(): void {
		self::register();
		foreach ( Shipcove_Site_Config::PLACEMENTS as $slug => $name ) {
			if ( ! term_exists( $slug, 'sc_placement' ) ) {
				wp_insert_term( $name, 'sc_placement', array( 'slug' => $slug ) );
			}
		}
	}
}
