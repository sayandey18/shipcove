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

echo "$passed passed, $failed failed\n";
exit( $failed ? 1 : 0 );
