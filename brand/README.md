# WPShip logo

| File | What it is |
|---|---|
| `wpship-logo.svg` | The master: the boat on the indigo tile. Everything else is made from it. |
| `wpship-mark.svg` | The boat alone in `currentColor`, for one-colour uses. |
| `wpship-logo-256.png` | 256 px PNG for docs and release pages. |
| `build-icons.py` | Redraws every icon file from the master. |

Files the script writes elsewhere:

- `installer/resources/icon.ico` (16, 20, 24, 32, 40, 48, 64, 128 and 256 px):
  the app's `.exe`, the installer, shortcuts and the taskbar.
- `installer/resources/icon.png` (512 px): electron-builder's fallback.
- `app/src/renderer/public/icon.png` (256 px): the window icon on Linux and
  when the app runs unpackaged.
- `app/src/renderer/assets/wpship-logo.svg`: the logo in the sidebar and the
  title strip.

```bash
python3 -m pip install cairosvg pillow   # once
python3 brand/build-icons.py
```

The plugin's admin page draws the same shapes inline
(`WPShip_Admin::logo()` in `plugin/wpship-receiver/includes/class-admin.php`);
update it by hand if the master changes. Usage rules are in
[DESIGN.md](../DESIGN.md#logo).

The logo is original artwork made for WPShip. It is not the WordPress logo and
must not be combined with it.
