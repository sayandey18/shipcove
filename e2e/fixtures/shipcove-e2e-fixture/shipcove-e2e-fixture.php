<?php
/**
 * Plugin Name: Shipcove E2E Fixture
 * Description: Test fixture for the Shipcove end-to-end suite. Stores site URLs inside serialized data and exposes a marker shortcode.
 * Version: 1.0.0
 * License: GPL-2.0-or-later
 */

defined( 'ABSPATH' ) || exit;

add_shortcode(
	'shipcove_marker',
	static function () {
		return '<span class="shipcove-marker">' . esc_html( get_option( 'e2efix_marker', 'missing' ) ) . '</span>';
	}
);

// A custom post type with its own pretty URLs (/books/<slug>/ and the /books/
// archive). Its rewrite rules exist only while this plugin is active, so the
// suite can tell whether production's rules were rebuilt with the new site's
// plugins loaded.
add_action(
	'init',
	static function () {
		register_post_type(
			'shipcove_book',
			array(
				'label'       => 'Books',
				'public'      => true,
				'has_archive' => true,
				'rewrite'     => array( 'slug' => 'books' ),
				'supports'    => array( 'title', 'editor' ),
			)
		);
	}
);
