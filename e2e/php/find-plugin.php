<?php
/** Prints the basename ("folder/file.php") of the plugin installed in the given folder. */
require __DIR__ . '/bootstrap.php';
$folder = $argv[1] ?? '';
// Only files directly in the folder count as the plugin's main file, the way
// WordPress lists it on the Plugins screen.
foreach ( get_plugins( '/' . $folder ) as $file => $data ) {
	if ( false === strpos( $file, '/' ) ) {
		echo $folder . '/' . $file . "\n";
		exit( 0 );
	}
}
e2e_fail( "no plugin found in $folder" );
