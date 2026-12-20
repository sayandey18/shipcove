#!/usr/bin/env bash
# Stops the local WordPress. Add --reset to delete its database and files too.
set -euo pipefail
cd "$(dirname "$0")"
if [ "${1:-}" = "--reset" ]; then docker compose down -v; else docker compose down; fi
