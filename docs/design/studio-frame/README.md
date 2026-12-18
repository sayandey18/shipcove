# Studio frame (concept A)

The December 2026 redesign of the Shipcove app and the receiver plugin, picked
from two concepts. The rules are in `DESIGN.md` ("Layout shell" and "Plugin
admin page and visitor page"); these pictures show the result.

All data in them is made up (`example.com`, sample site names).

- `app-*.png`: the built renderer in Electron with a fake `window.shipcove`, at
  1280 × 800. Light, dark, a publish in progress, History, Target hosts, and
  a first run with no Studio sites. `app-7` shows the other sites greyed
  out in the sidebar while a publish runs.
- `plugin-*.png`: Settings › Shipcove rendered from `class-admin.php` with
  WordPress functions stubbed and a simplified wp-admin menu around it, so
  the menu and buttons are close to, not exactly, WordPress's own. The
  end-to-end suite opens every tab on a real WordPress site.
- `plugin-5-visitor-page.png`: the page visitors see during a deployment,
  printed by `mu/shipcove-guard.php` itself.
