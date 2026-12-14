# Image used for both e2e sites.
# - "source" stands in for a WordPress Studio site: WordPress on SQLite via the
#   official SQLite Database Integration plugin, served over plain HTTP like Studio.
# - "target" stands in for a Plesk-hosted site: WordPress on MySQL behind an
#   nginx TLS proxy (Plesk also puts nginx in front of Apache).
FROM wordpress:php8.2-apache

# Shared-hosting-like PHP limits (these match common Plesk defaults), so the
# deployment engine has to work within them rather than with generous limits.
COPY plesk-like-php.ini /usr/local/etc/php/conf.d/zz-plesk-like.ini
