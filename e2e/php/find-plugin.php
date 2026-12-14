<?php
/** Prints the basename ("folder/file.php") of the plugin installed in the given folder. */
require __DIR__ . '/bootstrap.php';
$folder = $argv[1] ?? '';
foreach ( get_plugins( '/' . $folder ) as $file => $data ) {
	echo $folder . '/' . $file . "\n";
	exit( 0 );
}
e2e_fail( "no plugin found in $folder" );
