<?php
/** Activates a plugin by its "folder/file.php" basename. Usage: php activate-plugin.php <basename> */
require __DIR__ . '/bootstrap.php';
$basename = $argv[1] ?? '';
$result   = activate_plugin( $basename );
if ( is_wp_error( $result ) ) {
	e2e_fail( $result->get_error_message() );
}
echo "activated $basename\n";
