#!/usr/bin/env bash
# Builds the installable receiver plugin ZIP from plugin/.
# Usage: build-plugin-zip.sh <output-dir>
#
# The plugin's own build script (plugin/scripts/build-zip.sh) decides what goes
# in the ZIP and writes plugin/dist/shipcove-receiver-<version>.zip; this copies
# it to <output-dir>/shipcove-receiver.zip and checks it: one top-level folder
# that contains a PHP file with a "Plugin Name:" header, and no dev files.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT_DIR="$(mkdir -p "${1:-dist}" && cd "${1:-dist}" && pwd)"
OUT="$OUT_DIR/shipcove-receiver.zip"
rm -f "$OUT"

# Writes plugin/dist/shipcove-receiver-<version>.zip (deterministic bytes).
bash "$ROOT/plugin/scripts/build-zip.sh"
# The same version line build-zip.sh reads.
VERSION="$(sed -n 's/^ \* Version: *\([0-9][0-9.]*\).*/\1/p' "$ROOT/plugin/shipcove-receiver/shipcove-receiver.php" | head -1)"
cp "$ROOT/plugin/dist/shipcove-receiver-$VERSION.zip" "$OUT"

# Validate the result.
TOP=$(unzip -Z1 "$OUT" | cut -d/ -f1 | sort -u)
[ "$(echo "$TOP" | wc -l)" -eq 1 ] || { echo "ZIP must have exactly one top-level folder, found: $TOP" >&2; exit 1; }
if unzip -Z1 "$OUT" | grep -qE '(^|/)(tests?|node_modules|\.git)/'; then
  echo "ZIP contains development files" >&2; exit 1
fi
TMP="$(mktemp -d)"; unzip -q "$OUT" -d "$TMP"
grep -l "Plugin Name:" "$TMP/$TOP"/*.php > /dev/null || { echo "No plugin header in $TOP/*.php" >&2; exit 1; }
find "$TMP" -name '*.php' -print0 | xargs -0 -n1 php -l > /dev/null
rm -rf "$TMP"
echo "Built $OUT ($(du -h "$OUT" | cut -f1)), folder: $TOP"
