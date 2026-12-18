#!/usr/bin/env bash
# Builds the installable receiver plugin ZIP from plugin/.
# Usage: build-plugin-zip.sh <output-dir>
#
# If the plugin ships its own build script (plugin/scripts/build-zip.sh,
# plugin/bin/build-zip.sh or a "build-zip" composer script), that is used, so the plugin's owners decide
# what goes in the ZIP. Otherwise the plugin folder is zipped without
# development files. Either way the ZIP is checked: one top-level folder that
# contains a PHP file with a "Plugin Name:" header, and no dev files.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT_DIR="$(mkdir -p "${1:-dist}" && cd "${1:-dist}" && pwd)"
OUT="$OUT_DIR/shipcove-receiver.zip"
rm -f "$OUT"

if [ -f "$ROOT/plugin/scripts/build-zip.sh" ]; then
  # Writes plugin/dist/shipcove-receiver-<version>.zip (deterministic bytes).
  bash "$ROOT/plugin/scripts/build-zip.sh"
  BUILT=$(ls -t "$ROOT"/plugin/dist/shipcove-receiver-*.zip | head -1)
  cp "$BUILT" "$OUT"
elif [ -x "$ROOT/plugin/bin/build-zip.sh" ]; then
  (cd "$ROOT/plugin" && ./bin/build-zip.sh "$OUT")
elif [ -f "$ROOT/plugin/composer.json" ] && (cd "$ROOT/plugin" && composer run-script --list 2>/dev/null | grep -qE '^\s*build-zip\b'); then
  (cd "$ROOT/plugin" && SHIPCOVE_ZIP_OUT="$OUT" composer run-script build-zip)
else
  # Find the folder that holds the main plugin file.
  SRC="$ROOT/plugin"
  MAIN=$(grep -l -m1 "Plugin Name:" "$SRC"/*.php 2>/dev/null | head -1 || true)
  if [ -z "$MAIN" ]; then
    MAIN=$(grep -l -m1 "Plugin Name:" "$SRC"/*/*.php 2>/dev/null | head -1 || true)
    [ -n "$MAIN" ] && SRC="$(dirname "$MAIN")"
  fi
  [ -n "$MAIN" ] || { echo "No plugin main file found under plugin/" >&2; exit 1; }
  SLUG="$(basename "$MAIN" .php)"
  STAGE="$(mktemp -d)"
  mkdir -p "$STAGE/$SLUG"
  # Copy everything except development-only files.
  tar -C "$SRC" \
    --exclude='./tests' --exclude='./test' --exclude='./.git*' --exclude='./node_modules' \
    --exclude='./phpunit*' --exclude='./.phpunit*' --exclude='./phpcs*' --exclude='./.editorconfig' \
    --exclude='./bin' --exclude='./composer.lock' --exclude='./*.zip' \
    -cf - . | tar -C "$STAGE/$SLUG" -xf -
  # Ship only production composer deps if the plugin uses composer.
  if [ -f "$STAGE/$SLUG/composer.json" ]; then
    (cd "$STAGE/$SLUG" && rm -rf vendor && composer install --no-dev --optimize-autoloader --no-interaction --no-progress)
  fi
  (cd "$STAGE" && zip -qr "$OUT" "$SLUG")
  rm -rf "$STAGE"
fi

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
