<?php
/**
 * Plain-PHP unit tests for the Shipcove Site plugin (no WordPress needed):
 *   php tests/plugin/run.php   (from web/)
 * Runs in CI. WordPress-level behaviour is covered by the Docker end-to-end job.
 */

define( 'ABSPATH', __DIR__ . '/' );
define( 'SHIPCOVE_SITE_DIR', dirname( __DIR__, 2 ) . '/wordpress/shipcove-site' );
require SHIPCOVE_SITE_DIR . '/includes/class-config.php';
require SHIPCOVE_SITE_DIR . '/includes/class-contact.php';

$failed = 0;
$passed = 0;
function check( string $name, bool $ok ): void {
	global $failed, $passed;
	if ( $ok ) {
		++$passed;
	} else {
		++$failed;
		fwrite( STDERR, "FAIL: $name\n" );
	}
}

// Same vector as web/tests/unit/signature.test.ts: both sides must agree.
check(
	'signature test vector',
	'4a06a9c310d0345aa3ac9938998a105a09d2927a8e4bd01b6b110a5117d2d4a0' === Shipcove_Site_Config::sign( '0123456789abcdef0123456789abcdef', '1700000000', '{"type":"faq"}' )
);
check( 'home path', '/' === Shipcove_Site_Config::path_for_slug( 'home' ) );
check( 'privacy path', '/privacy' === Shipcove_Site_Config::path_for_slug( 'privacy' ) );
check( 'unknown page has no path', null === Shipcove_Site_Config::path_for_slug( 'sample-page' ) );
check( 'every repeater key is a safe slug', array() === array_filter( array_keys( Shipcove_Site_Config::REPEATERS ), static fn( $s ) => ! preg_match( '/^[a-z0-9-]{1,64}$/', $s ) ) );
check(
	'every repeater maps to a real page and a safe field name',
	array() === array_filter(
		Shipcove_Site_Config::REPEATERS,
		static fn( $r ) => ! isset( Shipcove_Site_Config::PAGES[ $r['page'] ] ) || ! preg_match( '/^[a-z0-9_]{1,64}$/', $r['field'] )
	)
);

$form = Shipcove_Site_Contact::form_template( array( 'A question', 'Press "x"' ) );
check( 'form has the website field names', str_contains( $form, '[text* your-name' ) && str_contains( $form, '[email* your-email' ) && str_contains( $form, '[select* your-topic' ) && str_contains( $form, '[textarea* your-message' ) );
check( 'form topics are quoted and stripped of quotes', str_contains( $form, '"A question" "Press x"' ) );
check( 'form message limits', str_contains( $form, 'minlength:10 maxlength:5000' ) );

// Stubs for the WordPress functions the revalidate class calls, and a
// PHP-FPM-style fastcgi_finish_request() so we can prove it is not called by
// the admin "Send a test notification" path.
$GLOBALS['shipcove_test_options']  = array();
$GLOBALS['shipcove_test_posts']    = 0;
$GLOBALS['shipcove_test_finished'] = false;

function get_option( $name, $default = false ) {
	return array_key_exists( $name, $GLOBALS['shipcove_test_options'] ) ? $GLOBALS['shipcove_test_options'][ $name ] : $default;
}
function update_option( $name, $value, $autoload = null ) {
	$GLOBALS['shipcove_test_options'][ $name ] = $value;
	return true;
}
function delete_option( $name ) {
	unset( $GLOBALS['shipcove_test_options'][ $name ] );
	return true;
}
function wp_json_encode( $data ) {
	return json_encode( $data );
}
function wp_remote_post( $url, $args = array() ) {
	++$GLOBALS['shipcove_test_posts'];
	return array( 'ok' => true );
}
function is_wp_error( $thing ) {
	return false;
}
function wp_remote_retrieve_response_code( $response ) {
	return 200;
}
function wp_remote_retrieve_body( $response ) {
	return '';
}
function wp_strip_all_tags( $string ) {
	return strip_tags( $string );
}
function untrailingslashit( $value ) {
	return rtrim( $value, '/\\' );
}
function wp_get_environment_type() {
	return 'local';
}
function wp_next_scheduled( $hook, $args = array() ) {
	return false;
}
function wp_schedule_single_event( $timestamp, $hook, $args = array() ) {
	return true;
}
function fastcgi_finish_request() {
	$GLOBALS['shipcove_test_finished'] = true;
}

define( 'SHIPCOVE_SITE_FRONTEND_URL', 'https://example.test' );
define( 'SHIPCOVE_SITE_REVALIDATE_SECRET', '0123456789abcdef0123456789abcdef' );
require SHIPCOVE_SITE_DIR . '/includes/class-revalidate.php';

// The test-notification button must deliver once, never end the HTTP response
// (which would swallow the redirect and leave a blank page), and clear the
// pending queue so the shutdown flush() cannot send the same events again.
Shipcove_Site_Revalidate::queue( array( 'type' => 'settings' ) );
Shipcove_Site_Revalidate::deliver_now();
check( 'deliver_now sends the test notification once', 1 === $GLOBALS['shipcove_test_posts'] );
check( 'deliver_now does not finish the HTTP request', false === $GLOBALS['shipcove_test_finished'] );
Shipcove_Site_Revalidate::flush();
check( 'shutdown flush does not send the test notification again', 1 === $GLOBALS['shipcove_test_posts'] );

echo "$passed passed, $failed failed\n";
exit( $failed ? 1 : 0 );
