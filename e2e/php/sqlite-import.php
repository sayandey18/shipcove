<?php
/**
 * What `studio wp sqlite import <file>` does, for the end-to-end suite: runs a
 * MySQL dump through a Studio-style site's SQLite Database Integration.
 * Usage: php sqlite-import.php <site root> <file.sql>
 */
if ( PHP_SAPI !== 'cli' || $argc < 3 ) {
	exit( 2 );
}
$_SERVER['HTTP_HOST']   = 'localhost:8881';
$_SERVER['REQUEST_URI'] = '/';
define( 'SHORTINIT', true );
require rtrim( $argv[1], '/' ) . '/wp-load.php';
global $wpdb;
if ( ! defined( 'SQLITE_DB_DROPIN_VERSION' ) && ! defined( 'DATABASE_TYPE' ) && false === stripos( get_class( $wpdb ), 'sqlite' ) ) {
	fwrite( STDERR, "This site does not run on SQLite.\n" );
	exit( 1 );
}
$sql = file_get_contents( $argv[2] );
// Statements end with ";\n"; values never hold a bare newline (the dump escapes them).
$count = 0;
foreach ( preg_split( "/;\n/", $sql ) as $stmt ) {
	$stmt = trim( $stmt );
	if ( '' === $stmt || 0 === strpos( $stmt, '--' ) && false === strpos( $stmt, "\n" ) ) {
		continue;
	}
	$stmt = preg_replace( '/^(--[^\n]*\n)+/', '', $stmt );
	if ( '' === trim( $stmt ) ) {
		continue;
	}
	$wpdb->suppress_errors( true );
	$ok = $wpdb->query( $stmt );
	if ( false === $ok || '' !== $wpdb->last_error ) {
		fwrite( STDERR, 'Error: ' . $wpdb->last_error . ' in: ' . substr( $stmt, 0, 300 ) . "\n" );
		exit( 1 );
	}
	++$count;
}
echo "Success: Imported $count statements.\n";
