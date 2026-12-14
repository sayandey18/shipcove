<?php
/**
 * Creates a WPShip access key with the receiver plugin's own code, exactly as
 * the "Create access key" button in Settings → WPShip does, and prints the
 * connection string. Usage: php create-key.php <label>
 */
require __DIR__ . '/bootstrap.php';
if ( ! class_exists( 'WPShip_Keys' ) ) {
	e2e_fail( 'WPShip_Keys not loaded: is the receiver plugin active?' );
}
list( $key_id, $secret ) = WPShip_Keys::create( $argv[1] ?? 'e2e' );
echo WPShip_Keys::connection_string( home_url(), $key_id, $secret ) . "\n";
