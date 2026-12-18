<?php
/**
 * Prints a JSON snapshot of the site's state, used to compare the source,
 * the target before deployment, after deployment and after rollback.
 * Usage: php snapshot.php [needle ...]
 * Each needle is counted across every text column of every table.
 */
require __DIR__ . '/bootstrap.php';
global $wpdb;

$needles = array_slice( $argv, 1 );

$out = array(
	'db_engine' => defined( 'DB_ENGINE' ) ? DB_ENGINE : 'mysql',
	'db_class'  => get_class( $wpdb ),
	'options'   => array(),
	'posts'     => array(),
	'media'     => array(),
	'users'     => array(),
	'needles'   => array(),
	'files'     => array(),
);

foreach ( array( 'siteurl', 'home', 'blogname', 'blogdescription', 'template', 'stylesheet', 'permalink_structure', 'e2efix_marker' ) as $name ) {
	$out['options'][ $name ] = get_option( $name );
}
$out['options']['active_plugins'] = array_values( (array) get_option( 'active_plugins', array() ) );
sort( $out['options']['active_plugins'] );

// Raw serialized value straight from the table, and whether it unserializes.
$raw = $wpdb->get_var( $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", 'e2efix_serialized' ) );
$out['serialized'] = array(
	'present'      => null !== $raw,
	'unserializes' => null !== $raw && false !== @unserialize( $raw, array( 'allowed_classes' => array( 'stdClass' ) ) ),
	'value'        => null !== $raw ? json_decode( wp_json_encode( @unserialize( $raw, array( 'allowed_classes' => array( 'stdClass' ) ) ) ), true ) : null,
);

$posts = get_posts(
	array(
		'post_type'      => array( 'post', 'page' ),
		'post_status'    => 'any',
		'posts_per_page' => -1,
		'orderby'        => 'title',
		'order'          => 'ASC',
	)
);
foreach ( $posts as $p ) {
	$meta_arr       = get_post_meta( $p->ID, 'e2efix_meta_arr', true );
	$out['posts'][] = array(
		'title'         => $p->post_title,
		'type'          => $p->post_type,
		'status'        => $p->post_status,
		'name'          => $p->post_name,
		'content_sha1'  => sha1( $p->post_content ),
		'content'       => strlen( $p->post_content ) < 4000 ? $p->post_content : null,
		'meta_url'      => get_post_meta( $p->ID, 'e2efix_meta_url', true ),
		'meta_arr'      => is_array( $meta_arr ) ? $meta_arr : null,
		'has_thumbnail' => has_post_thumbnail( $p ),
	);
}

$uploads = wp_get_upload_dir();
foreach ( get_posts( array( 'post_type' => 'attachment', 'post_status' => 'inherit', 'posts_per_page' => -1, 'orderby' => 'title', 'order' => 'ASC' ) ) as $a ) {
	$rel  = get_post_meta( $a->ID, '_wp_attached_file', true );
	$path = trailingslashit( $uploads['basedir'] ) . $rel;
	$meta = wp_get_attachment_metadata( $a->ID );
	$subs = array();
	if ( is_array( $meta ) && ! empty( $meta['sizes'] ) ) {
		foreach ( $meta['sizes'] as $size ) {
			$subs[] = file_exists( dirname( $path ) . '/' . $size['file'] );
		}
	}
	$out['media'][] = array(
		'title'          => $a->post_title,
		'file'           => $rel,
		'exists'         => file_exists( $path ),
		'size'           => file_exists( $path ) ? filesize( $path ) : null,
		'sha256'         => file_exists( $path ) ? hash_file( 'sha256', $path ) : null,
		'url'            => wp_get_attachment_url( $a->ID ),
		'subsizes_total' => count( $subs ),
		'subsizes_found' => count( array_filter( $subs ) ),
	);
}

foreach ( get_users( array( 'orderby' => 'login' ) ) as $u ) {
	$out['users'][] = array(
		'id'       => (int) $u->ID,
		'login'    => $u->user_login,
		'email'    => $u->user_email,
		'roles'    => array_values( $u->roles ),
		// A hash of the stored password hash: shows whether it changed, reveals nothing.
		'pass_sha' => hash( 'sha256', $u->user_pass ),
	);
}
// Posts whose author does not exist on this site.
$out['orphan_authors'] = (int) $wpdb->get_var(
	"SELECT COUNT(*) FROM {$wpdb->posts} p LEFT JOIN {$wpdb->users} u ON u.ID = p.post_author
	 WHERE p.post_author <> 0 AND u.ID IS NULL AND p.post_type NOT IN ('revision')"
);

// Count needles across all text-like columns of all tables with our prefix.
// The receiver plugin's own tables (<prefix>shipcove_*) log the source URL by
// design; they are not site content.
$tables = array_filter(
	$wpdb->get_col( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $wpdb->prefix ) . '%' ) ),
	static function ( $t ) use ( $wpdb ) {
		return 0 !== strpos( $t, $wpdb->prefix . 'shipcove_' );
	}
);
foreach ( $needles as $needle ) {
	$total = 0;
	$where = array();
	foreach ( $tables as $table ) {
		foreach ( $wpdb->get_results( "DESCRIBE `$table`" ) as $col ) {
			if ( preg_match( '/char|text|blob/i', $col->Type ) ) {
				$n = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM `$table` WHERE `{$col->Field}` LIKE %s", '%' . $wpdb->esc_like( $needle ) . '%' ) );
				if ( $n > 0 ) {
					$total                                  += $n;
					$where[ $table . '.' . $col->Field ] = $n;
				}
			}
		}
	}
	$out['needles'][ $needle ] = array(
		'rows'  => $total,
		'where' => $where,
	);
}

$child = get_theme_root() . '/shipcove-e2e-child/functions.php';
$out['files'] = array(
	'child_theme_functions_sha256' => file_exists( $child ) ? hash_file( 'sha256', $child ) : null,
	'fixture_plugin_present'       => file_exists( WP_PLUGIN_DIR . '/shipcove-e2e-fixture/shipcove-e2e-fixture.php' ),
	'themes'                       => array_values( array_map( 'basename', glob( get_theme_root() . '/*', GLOB_ONLYDIR ) ) ),
	'plugins'                      => array_values( array_map( 'basename', glob( WP_PLUGIN_DIR . '/*', GLOB_ONLYDIR ) ) ),
	'sqlite_dropin_present'        => file_exists( WP_CONTENT_DIR . '/db.php' ),
);

echo wp_json_encode( $out, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . "\n";
