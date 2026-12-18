<?php
/**
 * Runs inside a WordPress site with the receiver active (see
 * auth-check-twice.php for how). After a deployment or rollback the runner
 * leaves a flag; the next request must rebuild the permalinks once, with the
 * post types registered in that request, and not while maintenance mode is on.
 */
global $wpdb, $wp_rewrite;
$fails = 0;
function shipcove_t( $ok, $label ) {
	global $fails;
	echo ( $ok ? '  PASS  ' : '  FAIL  ' ) . $label . "\n";
	if ( ! $ok ) {
		$fails++;
	}
}
$flag_in_db = function () use ( $wpdb ) {
	return null !== $wpdb->get_var( $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", Shipcove_Permalinks::FLAG ) );
};

shipcove_t( false !== has_action( 'wp_loaded', array( 'Shipcove_Permalinks', 'maybe_flush' ) ), 'the flush runs on wp_loaded' );

// Pretty permalinks, and a post type registered by "the new site" in this
// request (WordPress adds a post type's permalinks only when pretty links are on).
$old_structure = get_option( 'permalink_structure' );
$wp_rewrite->set_permalink_structure( '/%postname%/' );
register_post_type( 'shipcove_ptest', array( 'public' => true, 'rewrite' => array( 'slug' => 'ptest-items' ) ) );
update_option( 'rewrite_rules', array( 'stale/?$' => 'index.php?stale=1' ) );

Shipcove_Permalinks::request_flush( $wpdb->options, '' );
shipcove_t( $flag_in_db(), 'request_flush leaves the flag in the options table' );
shipcove_t( false === get_option( 'rewrite_rules' ) || '' === get_option( 'rewrite_rules' ), 'request_flush deletes the stored rules' );

Shipcove_Maintenance::enable();
Shipcove_Permalinks::maybe_flush();
shipcove_t( $flag_in_db(), 'while maintenance mode is on the flag waits' );
Shipcove_Maintenance::disable();

Shipcove_Permalinks::maybe_flush();
shipcove_t( ! $flag_in_db(), 'the next request takes the flag' );
$rules = get_option( 'rewrite_rules' );
shipcove_t( is_array( $rules ) && count( preg_grep( '#^ptest-items/#', array_keys( $rules ) ) ) > 0, 'the rebuilt rules include the post type registered in that request' );
shipcove_t( is_array( $rules ) && ! isset( $rules['stale/?$'] ), 'the stale rules are gone' );

// Only one request flushes.
update_option( 'rewrite_rules', array( 'stale/?$' => 'index.php?stale=1' ) );
Shipcove_Permalinks::maybe_flush();
$rules = get_option( 'rewrite_rules' );
shipcove_t( is_array( $rules ) && isset( $rules['stale/?$'] ), 'without the flag nothing is flushed again' );

// Put the site back as it was.
$wp_rewrite->set_permalink_structure( $old_structure );
delete_option( 'rewrite_rules' );
$wpdb->delete( $wpdb->options, array( 'option_name' => Shipcove_Permalinks::FLAG ) );
wp_cache_delete( 'alloptions', 'options' );

echo $fails ? "$fails failed\n" : "all passed\n";
exit( $fails ? 1 : 0 );
