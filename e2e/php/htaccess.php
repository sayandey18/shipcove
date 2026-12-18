<?php
/**
 * Reads or prepares a site folder's .htaccess. Usage:
 *   php htaccess.php <dir> read          prints the file ("" if missing)
 *   php htaccess.php <dir> custom-only   leaves only a custom block, no
 *                                        WordPress block, as on a server whose
 *                                        site was on Plain permalinks
 */
if ( PHP_SAPI !== 'cli' ) {
	exit( 1 );
}
$dir  = rtrim( $argv[1] ?? '', '/' );
$mode = $argv[2] ?? 'read';
$file = $dir . '/.htaccess';
if ( '' === $dir || ! is_dir( $dir ) ) {
	fwrite( STDERR, "no folder $dir\n" );
	exit( 2 );
}
if ( 'read' === $mode ) {
	echo is_file( $file ) ? file_get_contents( $file ) : '';
	exit( 0 );
}
if ( 'custom-only' === $mode ) {
	// A host's own rule that a permalink flush must leave alone.
	$custom = "# BEGIN shipcove-e2e-custom\n<IfModule mod_headers.c>\nHeader set X-Shipcove-E2E-Custom keep\n</IfModule>\n# END shipcove-e2e-custom\n";
	file_put_contents( $file, $custom );
	@chown( $file, 'www-data' );
	@chgrp( $file, 'www-data' );
	echo "wrote custom-only $file\n";
	exit( 0 );
}
fwrite( STDERR, "unknown mode $mode\n" );
exit( 2 );
