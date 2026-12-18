<?php
/**
 * Seeds the Studio stand-in with content that exercises the hard parts of a
 * migration: URLs in post content, URLs inside serialized arrays (lengths must
 * be fixed after replacement), media files above PHP's upload limit, a child
 * theme, an active custom plugin, extra users and pretty permalinks.
 * Idempotent: running twice does not duplicate content.
 */
require __DIR__ . '/bootstrap.php';

$site = rtrim( $argv[1] ?? home_url(), '/' );

if ( get_option( 'e2efix_seeded' ) ) {
	echo "already seeded\n";
	exit( 0 );
}

update_option( 'blogdescription', 'Built locally in Studio' );
update_option( 'permalink_structure', '/%postname%/' );
update_option( 'e2efix_marker', 'marker-from-studio' );

// Child theme of twentytwentythree.
switch_theme( 'shipcove-e2e-child' );
if ( 'shipcove-e2e-child' !== get_stylesheet() ) {
	e2e_fail( 'could not switch to child theme' );
}

$activated = activate_plugin( 'shipcove-e2e-fixture/shipcove-e2e-fixture.php' );
if ( is_wp_error( $activated ) ) {
	e2e_fail( $activated->get_error_message() );
}

// Media: one large file (above the target's 2M upload_max_filesize) and one small.
$tmp_dir = get_temp_dir();
$big     = $tmp_dir . 'shipcove-e2e-large.png';
$img     = imagecreatetruecolor( 1100, 1100 );
mt_srand( 42 );
for ( $y = 0; $y < 1100; $y++ ) {
	for ( $x = 0; $x < 1100; $x++ ) {
		imagesetpixel( $img, $x, $y, mt_rand( 0, 0xFFFFFF ) );
	}
}
imagepng( $img, $big, 0 );
imagedestroy( $img );

$small = $tmp_dir . 'shipcove-e2e-small.jpg';
$img   = imagecreatetruecolor( 320, 200 );
imagefill( $img, 0, 0, imagecolorallocate( $img, 20, 120, 200 ) );
imagestring( $img, 5, 40, 90, 'Shipcove e2e', imagecolorallocate( $img, 255, 255, 255 ) );
imagejpeg( $img, $small, 90 );
imagedestroy( $img );

$attachment_ids = array();
foreach ( array( $big, $small ) as $file ) {
	$copy = $file . '.upload';
	copy( $file, $copy );
	$id = media_handle_sideload(
		array(
			'name'     => basename( $file ),
			'tmp_name' => $copy,
		),
		0
	);
	if ( is_wp_error( $id ) ) {
		e2e_fail( 'media: ' . $id->get_error_message() );
	}
	$attachment_ids[] = $id;
}
$large_url = wp_get_attachment_url( $attachment_ids[0] );
$small_url = wp_get_attachment_url( $attachment_ids[1] );

$page_id = wp_insert_post(
	array(
		'post_type'    => 'page',
		'post_status'  => 'publish',
		'post_title'   => 'About Studio Source',
		'post_content' => '<!-- wp:paragraph --><p>Read the <a href="' . $site . '/hello-from-studio/">first post</a>. [shipcove_marker]</p><!-- /wp:paragraph -->',
	),
	true
);
if ( is_wp_error( $page_id ) ) {
	e2e_fail( $page_id->get_error_message() );
}

$post_id = wp_insert_post(
	array(
		'post_status'  => 'publish',
		'post_title'   => 'Hello from Studio',
		'post_name'    => 'hello-from-studio',
		'post_content' => '<!-- wp:image --><figure class="wp-block-image"><img src="' . $small_url . '" alt=""/></figure><!-- /wp:image -->'
			. '<!-- wp:paragraph --><p>Large file: <a href="' . $large_url . '">download</a>. Escaped JSON URL: ' . str_replace( '/', '\\/', $site ) . '\\/about-studio-source\\/</p><!-- /wp:paragraph -->',
		'meta_input'   => array(
			'e2efix_meta_url' => $site . '/about-studio-source/',
			'e2efix_meta_arr' => array(
				'link' => $site . '/hello-from-studio/',
				'deep' => array( 'img' => $small_url ),
			),
		),
	),
	true
);
if ( is_wp_error( $post_id ) ) {
	e2e_fail( $post_id->get_error_message() );
}
set_post_thumbnail( $post_id, $attachment_ids[1] );

// A post of the fixture plugin's custom post type, served at /books/<slug>/.
$book_id = wp_insert_post(
	array(
		'post_type'    => 'shipcove_book',
		'post_status'  => 'publish',
		'post_title'   => 'Studio Field Guide',
		'post_name'    => 'studio-field-guide',
		'post_content' => '<p>A book from the custom post type. book-marker-from-studio</p>',
	),
	true
);
if ( is_wp_error( $book_id ) ) {
	e2e_fail( $book_id->get_error_message() );
}

// Unicode content, to catch charset problems in the SQLite → MySQL move.
wp_insert_post(
	array(
		'post_status'  => 'publish',
		'post_title'   => 'Ünïcödé ✓ 日本語 post',
		'post_content' => '<p>Emoji 🚀 and quotes \'single\' "double" and a backslash \\ survive.</p>',
	)
);

// Serialized option containing URLs: after replacement it must still unserialize.
update_option(
	'e2efix_serialized',
	array(
		'home'   => $site,
		'nested' => array(
			'about' => $site . '/about-studio-source/',
			'list'  => array( $site . '/a/', $site . '/bb/' ),
		),
		'object' => (object) array( 'url' => $site . '/obj/' ),
	)
);

wp_insert_user(
	array(
		'user_login' => 'studio-editor',
		'user_email' => 'editor@example.test',
		'user_pass'  => 'e2e-editor-password',
		'role'       => 'editor',
	)
);

update_option( 'e2efix_seeded', 1 );
echo "seeded source at $site\n";
