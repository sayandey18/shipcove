<?php
/**
 * Seeds the target ("production") site with content that only exists there,
 * so the suite can tell a rollback from a no-op and a deploy from a merge.
 */
require __DIR__ . '/bootstrap.php';
if ( get_option( 'wpship_e2e_target_seeded' ) ) {
	echo "target already seeded\n";
	exit( 0 );
}
update_option( 'blogdescription', 'Production before deploy' );
$id = wp_insert_post(
	array(
		'post_status'  => 'publish',
		'post_title'   => 'Production-only post',
		'post_content' => '<p>This post exists only on production before the deploy.</p>',
	),
	true
);
if ( is_wp_error( $id ) ) {
	e2e_fail( $id->get_error_message() );
}
update_option( 'wpship_e2e_target_seeded', 1 );
echo "target seeded\n";
