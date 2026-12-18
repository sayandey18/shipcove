<?php
/**
 * Creates a Shipcove access key with the receiver plugin's own code, exactly as
 * the "Create access key" button in Settings → Shipcove does, and prints the
 * connection string. Usage: php create-key.php <label>
 */
require __DIR__ . '/bootstrap.php';
if ( ! class_exists( 'Shipcove_Keys' ) ) {
	e2e_fail( 'Shipcove_Keys not loaded: is the receiver plugin active?' );
}
list( $key_id, $secret ) = Shipcove_Keys::create( $argv[1] ?? 'e2e' );
echo Shipcove_Keys::connection_string( home_url(), $key_id, $secret ) . "\n";
