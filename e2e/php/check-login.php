<?php
/**
 * Exits 0 when the login and password are accepted by this WordPress site.
 * Usage: php check-login.php <login> <password>
 */
require __DIR__ . '/bootstrap.php';
$user = wp_authenticate( $argv[1], $argv[2] );
echo is_wp_error( $user ) ? 'refused: ' . $user->get_error_code() . "\n" : "accepted\n";
exit( is_wp_error( $user ) ? 1 : 0 );
