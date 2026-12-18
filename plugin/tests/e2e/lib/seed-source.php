<?php
// Test content for the "Studio" source site. Runs inside WordPress (wpeval.php).
global $wpdb;
$u   = home_url();
$img = "$u/wp-content/uploads/2026/12/photo.jpg";
$h   = preg_replace( '#^https?://#', '', $u ); // host:port of the source site
switch_theme( 'studio-theme' );
activate_plugin( 'studio-helper/studio-helper.php' );
$content = "<!-- wp:paragraph --><p>Visit <a href=\"$u/about/\">about</a> or https://$h/secure and //$h/proto and " . rawurlencode( "$u/enc" ) . " but not http://{$h}0/x or http://$h.evil.com/</p><!-- /wp:paragraph -->";
$pid     = wp_insert_post( array( 'post_title' => 'Hello from Studio', 'post_name' => 'hello-from-studio', 'post_content' => $content, 'post_status' => 'publish' ) );
// Raw insert, so the JSON escaping survives (wp_insert_post strips backslashes).
$block = '<!-- wp:image {"url":"' . str_replace( '/', '\/', $img ) . '","id":5} --><figure><img src="' . $img . '"/></figure><!-- /wp:image -->'
	. "\n<p>Our website address is: $u.</p>";
$wpdb->insert( $wpdb->posts, array( 'post_title' => 'Raw Blocks', 'post_name' => 'raw-blocks', 'post_content' => $block, 'post_status' => 'publish', 'post_type' => 'post', 'post_date' => '2026-12-01 10:00:00', 'post_date_gmt' => '2026-12-01 10:00:00', 'post_modified' => '2026-12-01 10:00:00', 'post_modified_gmt' => '2026-12-01 10:00:00', 'post_content_filtered' => '', 'post_excerpt' => '', 'to_ping' => '', 'pinged' => '', 'guid' => "$u/?p=raw" ) );
wp_insert_post( array( 'post_title' => 'About', 'post_name' => 'about', 'post_type' => 'page', 'post_content' => "Unicode ✓ naïve 日本語 and 'quotes' \"dq\" back\\\\slash", 'post_status' => 'publish' ) );
class Shipcove_Seed_Obj {
	public $pub = '';
	private $priv = '';
	public function __construct( $u ) {
		$this->pub  = "$u/pub";
		$this->priv = "$u/priv";
	}
}
update_post_meta( $pid, 'studio_meta', array( 'link' => "$u/meta", 'nested' => array( 'deep' => "$u/deeper", 'n' => 5, 'inner' => serialize( array( 'x' => "$u/inner" ) ) ) ) );
update_option( 'studio_settings', array( 'home' => $u, 'logo' => "$u/wp-content/uploads/2026/12/bg.png", 'count' => 3, 'obj' => new Shipcove_Seed_Obj( $u ) ) );
update_option( 'studio_json', wp_json_encode( array( 'url' => "$u/json" ) ) );
update_option( 'shipcove_custom_setting', 'from-studio' ); // Not the plugin's own option: must be deployed.
set_theme_mod( 'header_image', "$u/wp-content/uploads/2026/12/bg.png" );
wp_insert_user( array( 'user_login' => 'editor1', 'user_pass' => 'editor-pass', 'role' => 'editor', 'user_email' => 'ed@example.test' ) );
$wpdb->query( "CREATE TABLE {$wpdb->prefix}custom_stuff (id INT AUTO_INCREMENT PRIMARY KEY, url VARCHAR(255), data BLOB, note TEXT) ENGINE=MyISAM DEFAULT CHARSET=utf8mb4" );
$wpdb->query( $wpdb->prepare( "INSERT INTO {$wpdb->prefix}custom_stuff (url,data,note) VALUES (%s, %s, %s), (%s, NULL, NULL)", "$u/custom", "\x00\x01\xff binary $u", "line1\nline2", "$u/second" ) );
$wpdb->query( "CREATE TABLE {$wpdb->prefix}nopk (a VARCHAR(100), b TEXT)" );
$wpdb->query( "INSERT INTO {$wpdb->prefix}nopk VALUES ('$u/a','x'),('$u/a','x'),('k','$u/b')" );
$wpdb->query( "CREATE TABLE {$wpdb->prefix}compk (a INT NOT NULL, b INT NOT NULL, v TEXT, PRIMARY KEY (a, b))" );
$wpdb->query( "INSERT INTO {$wpdb->prefix}compk VALUES (1,1,'$u/c1'),(1,2,'x'),(2,1,'$u/c2')" );
$active   = get_option( 'active_plugins' );
$active[] = 'sqlite-database-integration/load.php';
update_option( 'active_plugins', $active );
echo "seeded\n";
