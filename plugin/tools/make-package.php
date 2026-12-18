<?php
/**
 * Reference package builder for the Shipcove protocol (docs/PROTOCOL.md §4).
 *
 * The desktop app's engine builds packages itself. This script exists so the
 * receiver plugin can be tested on its own, and as a readable example of the
 * format. It builds a package from a WordPress directory and a MySQL-dialect
 * SQL dump.
 *
 * Usage:
 *   php make-package.php --wp-dir=/path/to/site --sql=dump.sql \
 *       --source-url=http://localhost:8881 --out=package.zip \
 *       [--prefix=wp_] [--dirs=themes,plugins,uploads] [--generator=name]
 *
 * Extra testing switches (they build deliberately broken packages):
 *   --add=zipPath=localFile   add an extra entry (also listed in checksums)
 *   --raw-add=zipPath=localFile  add an entry NOT listed in checksums
 */

if ( PHP_SAPI !== 'cli' ) {
	exit( 1 );
}

$opts = getopt( '', array( 'wp-dir:', 'sql:', 'source-url:', 'out:', 'prefix::', 'dirs::', 'generator::', 'add::', 'raw-add::' ) );
foreach ( array( 'wp-dir', 'sql', 'source-url', 'out' ) as $req ) {
	if ( empty( $opts[ $req ] ) ) {
		fwrite( STDERR, "Missing --$req\n" );
		exit( 2 );
	}
}

$wp_dir  = rtrim( $opts['wp-dir'], '/' );
$content = $wp_dir . '/wp-content';
$dirs    = isset( $opts['dirs'] ) ? explode( ',', $opts['dirs'] ) : array( 'themes', 'plugins', 'mu-plugins', 'uploads', 'languages', 'fonts' );
$prefix  = isset( $opts['prefix'] ) ? $opts['prefix'] : 'wp_';
$skip    = array( 'plugins/shipcove-receiver' );

$files = array(); // zip path => local path.
foreach ( $dirs as $d ) {
	$base = $content . '/' . $d;
	if ( ! is_dir( $base ) ) {
		continue;
	}
	$it = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $base, FilesystemIterator::SKIP_DOTS ) );
	foreach ( $it as $f ) {
		if ( $f->isLink() || ! $f->isFile() ) {
			continue;
		}
		$rel = $d . '/' . substr( $f->getPathname(), strlen( $base ) + 1 );
		foreach ( $skip as $s ) {
			if ( 0 === strpos( $rel, $s . '/' ) ) {
				continue 2;
			}
		}
		$files[ 'wp-content/' . $rel ] = $f->getPathname();
	}
}
if ( is_file( $content . '/index.php' ) ) {
	$files['wp-content/index.php'] = $content . '/index.php';
}
$files['database.sql'] = $opts['sql'];

$extra = array();
foreach ( (array) ( isset( $opts['add'] ) ? $opts['add'] : array() ) as $a ) {
	list( $zp, $lp ) = explode( '=', $a, 2 );
	$files[ $zp ]    = $lp;
}
foreach ( (array) ( isset( $opts['raw-add'] ) ? $opts['raw-add'] : array() ) as $a ) {
	list( $zp, $lp ) = explode( '=', $a, 2 );
	$extra[ $zp ]    = $lp;
}

ksort( $files, SORT_STRING );
$sums  = '';
$bytes = 0;
foreach ( $files as $zp => $lp ) {
	$sums  .= hash_file( 'sha256', $lp ) . '  ' . $zp . "\n";
	$bytes += filesize( $lp );
}

$wp_version = '';
if ( is_file( $wp_dir . '/wp-includes/version.php' ) ) {
	$src = file_get_contents( $wp_dir . '/wp-includes/version.php' );
	if ( preg_match( "/\\\$wp_version\\s*=\\s*'([^']+)'/", $src, $m ) ) {
		$wp_version = $m[1];
	}
}

$manifest = array(
	'schemaVersion' => 1,
	'generator'     => isset( $opts['generator'] ) ? $opts['generator'] : 'shipcove-make-package/1.0.0',
	'createdAt'     => gmdate( 'Y-m-d\TH:i:s\Z' ),
	'sourceUrl'     => $opts['source-url'],
	'wpVersion'     => $wp_version,
	'phpVersion'    => PHP_VERSION,
	'tablePrefix'   => $prefix,
	'db'            => array(
		'format'    => 'mysql-sql',
		'file'      => 'database.sql',
		'charset'   => 'utf8mb4',
		'collation' => 'utf8mb4_unicode_ci',
		'sha256'    => hash_file( 'sha256', $opts['sql'] ),
		'bytes'     => filesize( $opts['sql'] ),
	),
	'files'         => array(
		'root'            => 'wp-content/',
		'count'           => count( $files ) - 1,
		'bytes'           => $bytes - filesize( $opts['sql'] ),
		'checksums'       => 'checksums.sha256',
		'checksumsSha256' => hash( 'sha256', $sums ),
	),
);

@unlink( $opts['out'] );
$zip = new ZipArchive();
if ( true !== $zip->open( $opts['out'], ZipArchive::CREATE | ZipArchive::EXCL ) ) {
	fwrite( STDERR, "Cannot create {$opts['out']}\n" );
	exit( 1 );
}
$zip->addFromString( 'manifest.json', json_encode( $manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES ) );
$zip->addFromString( 'checksums.sha256', $sums );
foreach ( $files + $extra as $zp => $lp ) {
	$zip->addFile( $lp, $zp );
}
if ( ! $zip->close() ) {
	fwrite( STDERR, "Writing the zip failed\n" );
	exit( 1 );
}
echo json_encode(
	array(
		'out'      => $opts['out'],
		'bytes'    => filesize( $opts['out'] ),
		'sha256'   => hash_file( 'sha256', $opts['out'] ),
		'files'    => count( $files ),
	),
	JSON_UNESCAPED_SLASHES
) . "\n";
