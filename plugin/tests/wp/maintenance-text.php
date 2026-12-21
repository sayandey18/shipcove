<?php
/**
 * Runs inside a WordPress site with the receiver active (node e2e/run.mjs runs
 * every plugin/tests/wp/*.php). The site owner's own maintenance page text:
 * saved as an option that every publish keeps, written into the maintenance
 * flag when maintenance mode turns on, and shown by the guard.
 */
$fails = 0;
function shipcove_t( $ok, $label ) {
	global $fails;
	echo ( $ok ? '  PASS  ' : '  FAIL  ' ) . $label . "\n";
	if ( ! $ok ) {
		$fails++;
	}
}

// The guard in mu-plugins defines shipcove_guard_page_text(); load its source if it isn't installed.
if ( ! function_exists( 'shipcove_guard_page_text' ) ) {
	require_once Shipcove_Maintenance::guard_source();
}

$flag    = Shipcove_Maintenance::flag_file();
$had     = is_file( $flag ) ? file_get_contents( $flag ) : null;
$before  = get_option( Shipcove_Maintenance::TEXT_OPTION, null );
$default = Shipcove_Maintenance::default_text();

shipcove_t( in_array( Shipcove_Maintenance::TEXT_OPTION, Shipcove_DB::OWN_OPTIONS, true ), 'the text is kept from production on every publish' );

Shipcove_Maintenance::disable();
$saved = Shipcove_Maintenance::save_text( 'Wir sind gleich zurück', '' );
shipcove_t( array( 'title' => 'Wir sind gleich zurück', 'message' => '' ) === $saved, 'save_text keeps the heading, an empty message means the default' );
shipcove_t( ! is_file( $flag ), 'saving while maintenance mode is off does not turn it on' );
shipcove_t( array( 'title' => 'Wir sind gleich zurück', 'message' => $default['message'] ) === Shipcove_Maintenance::page_text(), 'page_text fills in the default message' );

Shipcove_Maintenance::enable();
$text = shipcove_guard_page_text( (string) file_get_contents( $flag ) );
shipcove_t( 'Wir sind gleich zurück' === $text['title'] && $default['message'] === $text['message'], 'turning maintenance mode on writes the text into the flag for the guard' );
shipcove_t( Shipcove_Maintenance::is_on() && abs( Shipcove_Maintenance::started_at() - time() ) < 5, 'the flag still reads as the time it was turned on' );

Shipcove_Maintenance::save_text( '', 'Ein neues Menü kommt.' );
$text = shipcove_guard_page_text( (string) file_get_contents( $flag ) );
shipcove_t( $default['title'] === $text['title'] && 'Ein neues Menü kommt.' === $text['message'], 'changing the text while maintenance mode is on changes the page at once' );

Shipcove_Maintenance::save_text( $default['title'], $default['message'] );
shipcove_t( null === get_option( Shipcove_Maintenance::TEXT_OPTION, null ), "saving Shipcove's own wording removes the setting" );
shipcove_t( (string) Shipcove_Maintenance::started_at() === trim( (string) file_get_contents( $flag ) ), 'and the flag goes back to holding only the time' );

// Put the site back as it was.
Shipcove_Maintenance::disable();
if ( null !== $had ) {
	file_put_contents( $flag, $had );
}
if ( null !== $before ) {
	update_option( Shipcove_Maintenance::TEXT_OPTION, $before, false );
}

echo $fails ? "$fails failed\n" : "all passed\n";
exit( $fails ? 1 : 0 );
