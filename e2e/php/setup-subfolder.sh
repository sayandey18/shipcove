#!/usr/bin/env bash
# Runs inside the "target" container. Makes a second WordPress in a subfolder
# of the web root, the way a Plesk domain often holds several sites side by
# side (https://example.com/projects/<site>/), with its own table prefix in
# the same database. The site starts on Plain permalinks with no .htaccess of
# its own, while the parent folder's site has a WordPress .htaccess that
# catches every URL the subfolder does not handle itself.
# Usage: setup-subfolder.sh <folder> <url>
set -euo pipefail
SUB="$1"
URL="$2"
if [ -e "$SUB/wp-config.php" ]; then
  echo "subfolder site already exists"
  exit 0
fi
mkdir -p "$SUB"
cp -a /usr/src/wordpress/. "$SUB/"
rm -f "$SUB/.htaccess"
sed "s/^\$table_prefix = .*/\$table_prefix = 'sub_';/" /var/www/html/wp-config.php > "$SUB/wp-config.php"
E2E_WP_ROOT="$SUB" php /e2e/php/install-site.php "$URL" "Subfolder Production"
chown -R www-data:www-data "$SUB"
echo "subfolder site ready at $URL"
