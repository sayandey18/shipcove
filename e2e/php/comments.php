<?php
/**
 * Adds or lists comments on this WordPress site, for the "keep live data"
 * check.
 * Usage:
 *   php comments.php add <post title> <author> <text>   prints the comment id
 *   php comments.php list                               prints JSON
 */
require __DIR__ . '/bootstrap.php';

$cmd = $argv[1] ?? '';
if ( 'add' === $cmd ) {
	$posts = get_posts( array( 'title' => $argv[2], 'post_type' => 'any', 'post_status' => 'any', 'numberposts' => 1 ) );
	if ( ! $posts ) {
		e2e_fail( 'no post titled ' . $argv[2] );
	}
	$id = wp_insert_comment(
		array(
			'comment_post_ID'      => $posts[0]->ID,
			'comment_author'       => $argv[3],
			'comment_author_email' => 'visitor@example.org',
			'comment_content'      => $argv[4],
			'comment_approved'     => 1,
		)
	);
	if ( ! $id ) {
		e2e_fail( 'comment not added' );
	}
	echo $id . "\n";
	exit( 0 );
}
if ( 'list' === $cmd ) {
	$out = array();
	foreach ( get_comments( array( 'status' => 'all', 'orderby' => 'comment_ID', 'order' => 'ASC' ) ) as $c ) {
		$post  = get_post( (int) $c->comment_post_ID );
		$out[] = array(
			'id'          => (int) $c->comment_ID,
			'author'      => $c->comment_author,
			'content'     => $c->comment_content,
			'post_title'  => $post ? $post->post_title : null,
			'post_count'  => $post ? (int) $post->comment_count : null,
		);
	}
	echo wp_json_encode( $out ) . "\n";
	exit( 0 );
}
e2e_fail( 'usage: comments.php add|list' );
