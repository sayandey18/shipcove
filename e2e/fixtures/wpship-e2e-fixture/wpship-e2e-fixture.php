<?php
/**
 * Plugin Name: WPShip E2E Fixture
 * Description: Test fixture for the WPShip end-to-end suite. Stores site URLs inside serialized data and exposes a marker shortcode.
 * Version: 1.0.0
 * License: GPL-2.0-or-later
 */

defined( 'ABSPATH' ) || exit;

add_shortcode(
	'wpship_marker',
	static function () {
		return '<span class="wpship-marker">' . esc_html( get_option( 'wpship_e2e_marker', 'missing' ) ) . '</span>';
	}
);
