<?php
/**
 * Draft preview: WordPress's Preview button opens the page on the Next.js
 * site with a signed, hour-long link. The secret itself never goes into the
 * link (web/src/app/api/preview/route.ts checks the signature).
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_Preview {

	public static function init(): void {
		add_filter( 'preview_post_link', array( __CLASS__, 'link' ), 10, 2 );
	}

	/** The website page a post shows on: the page itself, or the page that shows a card, question or person. */
	public static function slug_for( WP_Post $post ): string {
		if ( 'page' === $post->post_type ) {
			return null !== Shipcove_Site_Config::path_for_slug( $post->post_name ) ? $post->post_name : 'home';
		}
		if ( 'sc_person' === $post->post_type ) {
			return 'about';
		}
		if ( 'sc_card' === $post->post_type ) {
			$terms = wp_get_object_terms( $post->ID, 'sc_placement', array( 'fields' => 'slugs' ) );
			$first = is_array( $terms ) && $terms ? (string) $terms[0] : 'home';
			$slug  = explode( '-', $first )[0];
			return null !== Shipcove_Site_Config::path_for_slug( $slug ) ? $slug : 'home';
		}
		return 'home';
	}

	public static function url_for( WP_Post $post, ?int $now = null ): ?string {
		$frontend = Shipcove_Site_Config::frontend_url();
		$secret   = Shipcove_Site_Config::preview_secret();
		if ( '' === $frontend || '' === $secret ) {
			return null;
		}
		$slug = self::slug_for( $post );
		$ts   = (string) ( $now ?? time() );
		return add_query_arg(
			array(
				'slug' => $slug,
				'ts'   => $ts,
				'sig'  => Shipcove_Site_Config::sign( $secret, $ts, $slug ),
			),
			$frontend . '/api/preview'
		);
	}

	public static function link( $link, $post ) {
		$post = get_post( $post );
		if ( ! $post || ! in_array( $post->post_type, array( 'page', 'sc_card', 'sc_faq', 'sc_person' ), true ) ) {
			return $link;
		}
		return self::url_for( $post ) ?? $link;
	}
}
