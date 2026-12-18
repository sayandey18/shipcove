#!/usr/bin/env bash
# Runs inside the "source" container. Builds a site laid out the way WordPress
# Studio lays out its sites: a full WordPress root, the SQLite Database
# Integration plugin under wp-content/mu-plugins, a generated wp-content/db.php
# drop-in, and the database in wp-content/database/.ht.sqlite.
set -euo pipefail
ROOT=/var/www/html
SITE_URL="${SITE_URL:-http://localhost:8881}"

# The image's entrypoint copies WordPress into an empty web root before it
# starts Apache. Wait for Apache to answer, so we never copy at the same time.
for i in $(seq 1 120); do
  curl -s -o /dev/null http://localhost/ && break
  sleep 1
done
if [ ! -f "$ROOT/wp-includes/version.php" ]; then
  cp -a /usr/src/wordpress/. "$ROOT/"
fi

MU="$ROOT/wp-content/mu-plugins"
mkdir -p "$MU" "$ROOT/wp-content/database"
rm -rf "$MU/sqlite-database-integration"
cp -a /e2e-cache/sqlite-database-integration "$MU/sqlite-database-integration"

PLUGIN_PATH="$MU/sqlite-database-integration"
sed -e "s#{SQLITE_IMPLEMENTATION_FOLDER_PATH}#${PLUGIN_PATH}#g" \
    -e "s#{SQLITE_PLUGIN}#sqlite-database-integration/load.php#g" \
    "$PLUGIN_PATH/db.copy" > "$ROOT/wp-content/db.php"

# Fixture plugin and child theme.
rm -rf "$ROOT/wp-content/plugins/shipcove-e2e-fixture" "$ROOT/wp-content/themes/shipcove-e2e-child"
cp -a /e2e-fixtures/shipcove-e2e-fixture "$ROOT/wp-content/plugins/"
cp -a /e2e-fixtures/shipcove-e2e-child "$ROOT/wp-content/themes/"

if [ ! -f "$ROOT/wp-config.php" ]; then
  SALTS=$(php -r 'foreach (["AUTH_KEY","SECURE_AUTH_KEY","LOGGED_IN_KEY","NONCE_KEY","AUTH_SALT","SECURE_AUTH_SALT","LOGGED_IN_SALT","NONCE_SALT"] as $k) { echo "define( \x27$k\x27, \x27" . bin2hex(random_bytes(32)) . "\x27 );\n"; }')
  cat > "$ROOT/wp-config.php" <<PHP
<?php
// Studio-style config: no MySQL credentials are used, the db.php drop-in
// routes all queries to SQLite.
define( 'DB_NAME', 'database_name_here' );
define( 'DB_USER', 'username_here' );
define( 'DB_PASSWORD', 'password_here' );
define( 'DB_HOST', 'localhost' );
define( 'DB_CHARSET', 'utf8' );
define( 'DB_COLLATE', '' );
${SALTS}
\$table_prefix = 'wp_';
define( 'WP_DEBUG', false );
if ( ! defined( 'ABSPATH' ) ) {
	define( 'ABSPATH', __DIR__ . '/' );
}
require_once ABSPATH . 'wp-settings.php';
PHP
fi

php /e2e/php/install-site.php "$SITE_URL" "E2E Studio Source" 
php /e2e/php/seed-source.php "$SITE_URL"
# In Studio the site folder belongs to the person using the computer, and the
# app reads it as them. Hand it to the user who runs the suite (CI runs as a
# normal user, not root), and keep it writable for Apache in this container.
chown -R "${E2E_HOST_UID:-33}:${E2E_HOST_GID:-33}" "$ROOT"
chmod -R a+rwX "$ROOT"
echo "source site ready at $SITE_URL"
