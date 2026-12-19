#!/bin/sh
# Runs inside the WP-CLI container: installs WordPress, Secure Custom Fields
# and Contact Form 7, activates the Shipcove Site plugin and loads the
# approved content. Safe to run again.
set -eu
cd /var/www/html

for i in $(seq 1 60); do
  [ -f wp-config.php ] && wp db check >/dev/null 2>&1 && break
  sleep 2
done

if ! wp core is-installed 2>/dev/null; then
  wp core install --url=http://localhost:8890 --title="Shipcove CMS (local)" \
    --admin_user=admin --admin_password=admin --admin_email=admin@example.com --skip-email
fi

# Plugins come from wordpress.org, or from a local folder when
# SHIPCOVE_LOCAL_PLUGINS points to one (offline work).
for slug in secure-custom-fields contact-form-7; do
  if [ -d "/local-plugins/$slug" ]; then
    rm -rf "wp-content/plugins/$slug" && cp -R "/local-plugins/$slug" "wp-content/plugins/$slug"
    wp plugin activate "$slug"
  else
    wp plugin install "$slug" --activate
  fi
done
wp plugin activate shipcove-site

wp rewrite structure '/%postname%/' --hard >/dev/null
wp option update blog_public 0 >/dev/null
wp option update timezone_string UTC >/dev/null
# Nothing on the WordPress front end is public, so drop the sample content.
wp post delete 1 2 --force >/dev/null 2>&1 || true

wp eval-file /seed/seed.php /seed/content.json

# The user the website's draft preview signs in as (with an application password, see start.sh).
if ! wp user get preview >/dev/null 2>&1; then
  wp user create preview preview@example.com --role=editor --user_pass="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')" >/dev/null
fi
echo "WordPress is ready at http://localhost:8890/wp-admin (admin / admin)."
