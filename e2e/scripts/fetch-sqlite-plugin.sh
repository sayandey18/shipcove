#!/usr/bin/env bash
# Fetches the official SQLite Database Integration plugin (the same plugin
# WordPress Studio uses) at a pinned release and assembles the installable
# plugin folder into e2e/.cache/sqlite-database-integration.
#
# The plugin is taken from its GitHub repository rather than wordpress.org so
# the same source works in CI and in restricted networks. The repo is a
# monorepo whose plugin folder links its database package with a symlink; we
# copy with -L to resolve it, which is what the project's own release build does.
set -euo pipefail

VERSION="${SQLITE_PLUGIN_VERSION:-v3.2.1}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
CACHE="$HERE/.cache"
SRC="$CACHE/sqlite-database-integration-src"
OUT="$CACHE/sqlite-database-integration"

mkdir -p "$CACHE"
if [ -f "$OUT/load.php" ] && [ -f "$CACHE/sqlite-plugin.version" ] && [ "$(cat "$CACHE/sqlite-plugin.version")" = "$VERSION" ]; then
  echo "SQLite plugin $VERSION already prepared at $OUT"
  exit 0
fi

rm -rf "$SRC" "$OUT"
GIT_LFS_SKIP_SMUDGE=1 git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$VERSION" \
  https://github.com/WordPress/sqlite-database-integration "$SRC"

PLUGIN_DIR="$SRC/packages/plugin-sqlite-database-integration"
if [ ! -f "$PLUGIN_DIR/load.php" ]; then
  # Older releases kept the plugin at the repository root.
  PLUGIN_DIR="$SRC"
fi
cp -rL "$PLUGIN_DIR" "$OUT"
rm -rf "$OUT/.git" "$OUT/tests"
test -f "$OUT/wp-includes/sqlite/db.php"
test -f "$OUT/db.copy"
echo "$VERSION" > "$CACHE/sqlite-plugin.version"
echo "SQLite plugin $VERSION prepared at $OUT"
