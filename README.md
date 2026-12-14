# WPShip

One-click deployment from WordPress Studio (local) to a Plesk-hosted WordPress site over HTTPS, without SSH or FTP.

Layout (work in progress):

- `plugin/` – WordPress receiver plugin (PHP) with a signed REST API
- `engine/` – Node.js/TypeScript deployment engine
- `app/` – Electron + React desktop app
- `installer/`, `e2e/`, `docs/` – Windows installer, end-to-end tests, documentation

The wire protocol shared by all parts is in `docs/PROTOCOL.md`.
