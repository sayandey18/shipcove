#!/usr/bin/env bash
# Builds the installable plugin ZIP: plugin/dist/shipcove-receiver-<version>.zip
# The version comes from the "Version:" header in shipcove-receiver.php.
# Usage: plugin/scripts/build-zip.sh   (needs php with the zip extension)
set -euo pipefail
# Fixed timestamps must be encoded as UTC on Windows and Linux alike.
export TZ=UTC
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/shipcove-receiver"
VERSION="$(sed -n 's/^ \* Version: *\([0-9][0-9.]*\).*/\1/p' "$SRC/shipcove-receiver.php" | head -1)"
[ -n "$VERSION" ] || { echo "Could not read the plugin version"; exit 1; }
OUT="$ROOT/dist/shipcove-receiver-$VERSION.zip"
mkdir -p "$ROOT/dist"
rm -f "$OUT"

# Syntax-check every PHP file first.
find "$SRC" -name '*.php' -print0 | xargs -0 -n1 php -l >/dev/null

# Deterministic ZIP: sorted entries, fixed timestamps, folder shipcove-receiver/.
php -r '
date_default_timezone_set( "UTC" );
$src = $argv[1]; $out = $argv[2];
$files = array();
$it = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $src, FilesystemIterator::SKIP_DOTS ) );
foreach ( $it as $f ) {
	if ( $f->isLink() ) { fwrite( STDERR, "symlink in plugin folder: $f\n" ); exit( 1 ); }
	$rel = str_replace( "\\", "/", substr( $f->getPathname(), strlen( $src ) + 1 ) );
	if ( preg_match( "#(^|/)\\.|~$#", $rel ) ) { continue; }
	$files[] = $rel;
}
sort( $files );
$z = new ZipArchive();
$z->open( $out, ZipArchive::CREATE | ZipArchive::OVERWRITE ) || exit( 1 );
$z->addEmptyDir( "shipcove-receiver" );
$z->setMtimeName( "shipcove-receiver/", 1767225600 );
$z->setExternalAttributesName( "shipcove-receiver/", ZipArchive::OPSYS_UNIX, 040755 << 16 );
foreach ( $files as $rel ) {
	$name     = "shipcove-receiver/" . $rel;
	$path     = "$src/$rel";
	$contents = file_get_contents( $path );
	if ( false === $contents ) { fwrite( STDERR, "cannot read $path\n" ); exit( 1 ); }
	// The ZIP is built from LF files even if a Windows checkout left CRLF in
	// the working tree; binary fonts are copied untouched.
	if ( ! preg_match( "/\\.woff2$/i", $rel ) ) {
		$contents = str_replace( "\r\n", "\n", $contents );
		if ( false !== strpos( $contents, "\r" ) ) {
			fwrite( STDERR, "bare CR line ending in $rel\n" );
			exit( 1 );
		}
	}
	if ( ! $z->addFromString( $name, $contents ) ) {
		fwrite( STDERR, "cannot add $name\n" );
		exit( 1 );
	}
	$z->setMtimeName( $name, 1767225600 );
	$z->setExternalAttributesName( $name, ZipArchive::OPSYS_UNIX, 0100644 << 16 );
}
$z->close();
' "$SRC" "$OUT"

php -r '$z = new ZipArchive(); $z->open( $argv[1] ) === true || exit( 1 ); echo $z->numFiles, " entries\n";' "$OUT"
HASH="$(php -r 'echo hash_file( "sha256", $argv[1] );' "$OUT")"
printf '%s  %s\n' "$HASH" "$(basename "$OUT")" > "$OUT.sha256"
cat "$OUT.sha256"
echo "Built $OUT"
