#!/usr/bin/env bash
# Builds the installable plugin ZIP: plugin/dist/shipcove-receiver-<version>.zip
# The version comes from the "Version:" header in shipcove-receiver.php.
# Usage: plugin/scripts/build-zip.sh   (needs php with the zip extension, or zip)
set -euo pipefail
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
$src = $argv[1]; $out = $argv[2];
$files = array();
$it = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $src, FilesystemIterator::SKIP_DOTS ) );
foreach ( $it as $f ) {
	if ( $f->isLink() ) { fwrite( STDERR, "symlink in plugin folder: $f\n" ); exit( 1 ); }
	$rel = substr( $f->getPathname(), strlen( $src ) + 1 );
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
	$name = "shipcove-receiver/" . $rel;
	$z->addFile( "$src/$rel", $name );
	$z->setMtimeName( $name, 1767225600 );
	$z->setExternalAttributesName( $name, ZipArchive::OPSYS_UNIX, 0100644 << 16 );
}
$z->close();
' "$SRC" "$OUT"

php -r '$z = new ZipArchive(); $z->open( $argv[1] ) === true || exit( 1 ); echo $z->numFiles, " entries\n";' "$OUT"
(cd "$ROOT/dist" && sha256sum "$(basename "$OUT")" | tee "$(basename "$OUT").sha256")
echo "Built $OUT"
