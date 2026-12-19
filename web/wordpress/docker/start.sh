#!/usr/bin/env bash
# Starts the local WordPress for the Shipcove website and connects it to
# `npm run dev`. Run from web/:  bash wordpress/docker/start.sh
# Creates wordpress/docker/.env and web/.env.local with fresh local secrets
# the first time (both are git-ignored).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
web="$(cd "$here/../.." && pwd)"
cd "$here"

secret() { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

if [ ! -f .env ]; then
  cat > .env <<ENV
SHIPCOVE_SITE_REVALIDATE_SECRET=$(secret)
SHIPCOVE_SITE_PREVIEW_SECRET=$(secret)
SHIPCOVE_SITE_FORWARD_SECRET=$(secret)
ENV
fi
# shellcheck disable=SC1091
source .env

docker compose up -d --wait db mailpit wordpress
docker compose run --rm cli sh /setup.sh

form_id="$(docker compose run --rm cli wp eval 'echo (int) get_field("contact_form_id", "option");' 2>/dev/null | tail -n1)"

if [ ! -f "$web/.env.local" ]; then
  app_password="$(docker compose run --rm cli wp user application-password create preview shipcove-website --porcelain | tail -n1)"
  cat > "$web/.env.local" <<ENV
WORDPRESS_URL=http://localhost:8890
REVALIDATE_SECRET=$SHIPCOVE_SITE_REVALIDATE_SECRET
PREVIEW_SECRET=$SHIPCOVE_SITE_PREVIEW_SECRET
CONTACT_FORWARD_SECRET=$SHIPCOVE_SITE_FORWARD_SECRET
WORDPRESS_PREVIEW_USER=preview
WORDPRESS_PREVIEW_APP_PASSWORD=$app_password
CF7_FORM_ID=$form_id
SITE_URL=http://localhost:3000
SITE_INDEXABLE=false
ENV
  echo "Wrote web/.env.local"
fi
echo "Next: cd web && npm run dev, then open http://localhost:3000"
