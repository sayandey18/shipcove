<?php
/**
 * Runs inside a WordPress site with the receiver active (the repository e2e
 * suite runs every plugin/tests/wp/*.php). Checks the database work behind
 * options.keepTables (class-keep.php) on throwaway tables with their own
 * prefixes, so the real site is never touched:
 *   wpkp01_ stands for production, wpkt01_ for the incoming (staging) tables.
 */
$fails = 0;
function shipcove_keep_t( $ok, $label ) {
	global $fails;
	echo ( $ok ? '  PASS  ' : '  FAIL  ' ) . $label . "\n";
	if ( ! $ok ) {
		$fails++;
	}
}

global $wpdb;
$p    = 'wpkp01_';
$tmp  = 'wpkt01_';
$site = $wpdb->base_prefix;
$q    = array( 'Shipcove_DB', 'q' );
$val  = array( 'Shipcove_DB', 'value' );
$drop = function () use ( $p, $tmp ) {
	foreach ( array_merge( Shipcove_DB::tables_with_prefix( $p ), Shipcove_DB::tables_with_prefix( $tmp ) ) as $t ) {
		Shipcove_DB::q( 'DROP TABLE IF EXISTS ' . Shipcove_DB::ident( $t ) );
	}
};
$drop();
$lines = array();
$log   = function ( $m ) use ( &$lines ) {
	$lines[] = $m;
};

try {
	// Production: three posts, a placeholder reserving order 50, comments, orders 50 and 60, form entries.
	foreach ( array( 'posts', 'comments' ) as $t ) {
		$q( "CREATE TABLE `{$p}{$t}` LIKE `{$site}{$t}`" );
		$q( "CREATE TABLE `{$tmp}{$t}` LIKE `{$site}{$t}`" );
	}
	$q( "CREATE TABLE `{$p}wc_orders` (id BIGINT UNSIGNED NOT NULL PRIMARY KEY, status VARCHAR(20))" );
	$q( "CREATE TABLE `{$tmp}wc_orders` (id BIGINT UNSIGNED NOT NULL PRIMARY KEY, status VARCHAR(20))" );
	$q( "CREATE TABLE `{$p}gf_entry` (id BIGINT UNSIGNED NOT NULL PRIMARY KEY, form_id INT)" );
	$q( "CREATE TABLE `{$tmp}gf_form` (id INT NOT NULL PRIMARY KEY)" );
	$post = function ( $prefix, $id, $type = 'post' ) use ( $q ) {
		$q( "INSERT INTO `{$prefix}posts` (ID, post_author, post_date, post_date_gmt, post_content, post_title, post_excerpt, post_status, post_name, to_ping, pinged, post_modified, post_modified_gmt, post_content_filtered, post_type) VALUES ({$id}, 1, NOW(), NOW(), '', 'p{$id}', '', 'publish', 'p{$id}', '', '', NOW(), NOW(), '', '{$type}')" );
	};
	foreach ( array( 1, 2, 3 ) as $id ) {
		$post( $p, $id );
		$post( $tmp, $id );
	}
	// Studio's post 3 is a different post (a page) that happens to have the same ID.
	$q( "UPDATE `{$tmp}posts` SET post_type = 'page', post_name = 'studio-page' WHERE ID = 3" );
	$post( $p, 50, Shipcove_Keep::PLACEHOLDER );
	$comment = function ( $prefix, $id, $post_id, $approved ) use ( $q ) {
		$q( "INSERT INTO `{$prefix}comments` (comment_ID, comment_post_ID, comment_author, comment_author_email, comment_author_url, comment_author_IP, comment_date, comment_date_gmt, comment_content, comment_approved, comment_agent, comment_type) VALUES ({$id}, {$post_id}, 'a', '', '', '', NOW(), NOW(), 'c', '{$approved}', '', 'comment')" );
	};
	$comment( $p, 1, 1, '1' );
	$comment( $p, 2, 1, '0' );
	$comment( $p, 3, 999, '1' );
	$comment( $p, 4, 3, '1' );
	$comment( $tmp, 1, 2, '1' );
	$q( "INSERT INTO `{$p}wc_orders` VALUES (50, 'wc-completed'), (60, 'wc-processing')" );
	$q( "INSERT INTO `{$tmp}wc_orders` VALUES (7, 'wc-pending')" );
	$q( "INSERT INTO `{$p}gf_entry` VALUES (1, 1), (2, 5)" );
	$q( "INSERT INTO `{$tmp}gf_form` VALUES (1)" );

	// 1. The package's copies go; production's stay.
	$kept = Shipcove_Keep::drop_package_copies( $tmp, $p, array( 'comments', 'gf_entry', 'nothere', 'wc_orders' ), $log );
	shipcove_keep_t( array( 'comments', 'gf_entry', 'wc_orders' ) === $kept, 'tables production has are kept: ' . implode( ',', $kept ) );
	shipcove_keep_t( ! Shipcove_DB::table_exists( $tmp . 'comments' ) && ! Shipcove_DB::table_exists( $tmp . 'wc_orders' ), 'the package\'s comments and orders are dropped' );
	shipcove_keep_t( Shipcove_DB::table_exists( $p . 'comments' ) && 4 === (int) $val( "SELECT COUNT(*) FROM `{$p}comments`" ), 'production\'s comments are untouched' );
	shipcove_keep_t( $kept === Shipcove_Keep::drop_package_copies( $tmp, $p, array( 'comments', 'gf_entry', 'nothere', 'wc_orders' ), $log ), 'running it again changes nothing (a resumed step)' );

	// 2. No order shares an ID with an incoming post.
	shipcove_keep_t( 0 === Shipcove_Keep::order_id_clashes( $tmp, $p, $kept ), 'no clash between live orders and incoming posts' );

	// 3. Just before the swap.
	Shipcove_Keep::sync_before_swap( $tmp, $p, $kept, $log );
	shipcove_keep_t( Shipcove_Keep::PLACEHOLDER === $val( "SELECT post_type FROM `{$tmp}posts` WHERE ID = 50" ), 'the placeholder reserving live order 50 is copied in' );
	// A new post (or order placeholder) after the swap gets an ID past every live order.
	$q( "INSERT INTO `{$tmp}posts` (post_author, post_date, post_date_gmt, post_content, post_title, post_excerpt, post_status, post_name, to_ping, pinged, post_modified, post_modified_gmt, post_content_filtered) VALUES (1, NOW(), NOW(), '', 'new', '', 'draft', 'new', '', '', NOW(), NOW(), '')" );
	$next = (int) $val( "SELECT MAX(ID) FROM `{$tmp}posts` WHERE post_title = 'new'" );
	$q( "DELETE FROM `{$tmp}posts` WHERE post_title = 'new'" );
	shipcove_keep_t( $next >= 61, "the next post ID is past every live order (got {$next})" );
	shipcove_keep_t( '1' === $val( "SELECT comment_count FROM `{$tmp}posts` WHERE ID = 1" ), 'post 1 counts its one approved live comment' );
	shipcove_keep_t( '0' === $val( "SELECT comment_count FROM `{$tmp}posts` WHERE ID = 2" ), 'post 2 no longer counts the Studio comment that was dropped' );
	Shipcove_Keep::sync_before_swap( $tmp, $p, $kept, $log );
	shipcove_keep_t( 1 === (int) $val( "SELECT COUNT(*) FROM `{$tmp}posts` WHERE ID = 50" ), 'running it again does not copy the placeholder twice' );

	// 4. Kept rows that point nowhere become warnings.
	$warnings = Shipcove_Keep::orphan_warnings( $tmp, $p, $kept );
	shipcove_keep_t( 3 === count( $warnings ), 'three warnings: ' . implode( ' / ', $warnings ) );
	shipcove_keep_t( false !== strpos( implode( ' ', $warnings ), '1 comment(s) on live posts' ), 'one comment on a live post whose ID is now a different Studio post' );
	shipcove_keep_t( false !== strpos( implode( ' ', $warnings ), '1 comment(s)' ), 'one comment on a post that is not in the published site' );
	shipcove_keep_t( false !== strpos( implode( ' ', $warnings ), '1 Gravity Forms entr' ), 'one entry for a form that is not in the published site' );

	// 5. A live order whose ID an incoming post has taken stops the deployment.
	$post( $tmp, 60 );
	$threw = '';
	try {
		Shipcove_Keep::check_order_ids( $tmp, $p, $kept );
	} catch ( RuntimeException $e ) {
		$threw = $e->getMessage();
	}
	shipcove_keep_t( false !== strpos( $threw, '1 order(s)' ), 'an order sharing its ID with a Studio post is refused: ' . $threw );
	shipcove_keep_t( 0 === Shipcove_Keep::order_id_clashes( $tmp, $p, array( 'comments' ) ), 'without keeping orders there is nothing to check' );
} catch ( Throwable $e ) {
	shipcove_keep_t( false, 'unexpected error: ' . $e->getMessage() );
} finally {
	$drop();
}

echo $fails ? "$fails failed\n" : "all passed\n";
exit( $fails ? 1 : 0 );
