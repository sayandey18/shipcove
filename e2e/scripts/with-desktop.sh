#!/usr/bin/env bash
# Runs a command with what the desktop app needs on a headless Linux box:
# a D-Bus session, an unlocked gnome-keyring (the app refuses to keep secrets
# without real OS encryption) and a virtual display.
# Usage: e2e/scripts/with-desktop.sh node e2e/run.mjs --via-app
set -euo pipefail
if [ -z "${SHIPCOVE_DESKTOP_INNER:-}" ]; then
  export SHIPCOVE_DESKTOP_INNER=1
  exec dbus-run-session -- "$0" "$@"
fi
# Throwaway keyring for this session only.
export XDG_DATA_HOME="$(mktemp -d)"
eval "$(printf 'e2e-keyring\n' | gnome-keyring-daemon --unlock --components=secrets)"
export GNOME_KEYRING_CONTROL SSH_AUTH_SOCK
exec xvfb-run -a "$@"
