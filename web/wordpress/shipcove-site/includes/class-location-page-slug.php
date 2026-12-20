<?php
/**
 * SCF location rule "Website page": matches a page by its slug, which stays
 * the same on every install (page IDs don't).
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_Location_Page_Slug extends ACF_Location {

	public function initialize() {
		$this->name           = 'shipcove_page_slug';
		$this->label          = 'Website page';
		$this->category       = 'page';
		$this->object_type    = 'post';
		$this->object_subtype = 'page';
	}

	public function match( $rule, $screen, $field_group ) {
		$post_id = isset( $screen['post_id'] ) ? (int) $screen['post_id'] : 0;
		if ( ! $post_id ) {
			return false;
		}
		$post = get_post( $post_id );
		if ( ! $post || 'page' !== $post->post_type ) {
			return false;
		}
		return $this->compare_to_rule( $post->post_name, $rule );
	}

	public function get_values( $rule ) {
		return array_combine( array_keys( Shipcove_Site_Config::PAGES ), array_map( 'ucfirst', array_keys( Shipcove_Site_Config::PAGES ) ) );
	}
}
