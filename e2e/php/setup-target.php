<?php
/**
 * Seeds the target ("production") site with content that only exists there,
 * so the suite can tell a rollback from a no-op and a deploy from a merge.
 */
require __DIR__ . '/bootstrap.php';
if ( get_option( 'e2efix_target_seeded' ) ) {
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
// Production's own accounts, different from Studio's, so a deploy that keeps
// production's users can be told apart from one that replaces them.
wp_set_password( 'production-admin-password', 1 );
$editor = wp_insert_user(
	array(
		'user_login' => 'prod-editor',
		'user_pass'  => 'prod-editor-password',
		'user_email' => 'prod-editor@example.test',
		'role'       => 'editor',
	)
);
if ( is_wp_error( $editor ) ) {
	e2e_fail( $editor->get_error_message() );
}
update_option( 'e2efix_target_seeded', 1 );
echo "target seeded\n";
