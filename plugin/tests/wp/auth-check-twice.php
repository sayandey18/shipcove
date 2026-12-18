<?php
/**
 * Runs inside a WordPress site with the receiver active. The repository e2e
 * suite (node e2e/run.mjs) runs every plugin/tests/wp/*.php this way, and
 * plugin/tests/e2e/run.sh runs
 * it automatically; to run it by hand:
 *   php plugin/tests/e2e/lib/wpeval.php /path/to/wordpress plugin/tests/wp/auth-check-twice.php
 * Regression test: WordPress calls the permission callback again for each
 * handler when it builds the Allow header. A second call on the same request
 * must give the same answer and must not count a failure or burn the nonce.
 */
global $wpdb;
$fails = 0;
function shipcove_t( $ok, $label ) {
	global $fails;
	echo ( $ok ? '  PASS  ' : '  FAIL  ' ) . $label . "\n";
	if ( ! $ok ) {
		$fails++;
	}
}

list( $key_id, $secret ) = Shipcove_Keys::create( 'auth-twice test' );
$hits  = Shipcove_DB::table( 'hits' );
$ip    = Shipcove_Auth::client_ip();
$fbkt  = hash( 'sha256', 'fail|' . $ip );
$wpdb->delete( $hits, array( 'bucket' => $fbkt ) );

$make = function ( $nonce ) use ( $key_id, $secret ) {
	$ts  = (string) time();
	$req = new WP_REST_Request( 'GET', '/shipcove/v1/status' );
	$req->set_header( 'X-Shipcove-Key', $key_id );
	$req->set_header( 'X-Shipcove-Timestamp', $ts );
	$req->set_header( 'X-Shipcove-Nonce', $nonce );
	$req->set_header( 'X-Shipcove-Signature', Shipcove_Auth::sign( $secret, 'GET', '/shipcove/v1/status', $ts, $nonce, '' ) );
	return $req;
};

$nonce = 'twice' . bin2hex( random_bytes( 8 ) );
$req   = $make( $nonce );
shipcove_t( true === Shipcove_Auth::check( $req ), 'first check on a signed request passes' );
shipcove_t( true === Shipcove_Auth::check( $req ), 'second check on the same request object passes too' );
shipcove_t( 0 === (int) $wpdb->get_var( $wpdb->prepare( "SELECT hits FROM {$hits} WHERE bucket = %s", $fbkt ) ), 'no failure was counted' );

$again = Shipcove_Auth::check( $make( $nonce ) );
shipcove_t( is_wp_error( $again ) && 'shipcove_replay' === $again->get_error_code(), 'a new request with the same nonce is still refused as a replay' );
$wpdb->delete( $hits, array( 'bucket' => $fbkt ) );

// Full REST dispatch, which is where WordPress builds the Allow header.
$_SERVER['REMOTE_ADDR'] = $ip;
for ( $i = 0; $i < 5; $i++ ) {
	$dreq = $make( 'disp' . bin2hex( random_bytes( 8 ) ) );
	$res  = rest_get_server()->dispatch( $dreq );
	$res  = rest_send_allow_header( $res, rest_get_server(), $dreq );
	$ok  = 200 === $res->get_status();
}
shipcove_t( $ok, 'five full dispatches with the Allow header return 200' );
shipcove_t( 0 === (int) $wpdb->get_var( $wpdb->prepare( "SELECT hits FROM {$hits} WHERE bucket = %s", $fbkt ) ), 'and count no failures' );

Shipcove_Keys::revoke( $key_id );
echo $fails ? "$fails failed\n" : "all passed\n";
exit( $fails ? 1 : 0 );
