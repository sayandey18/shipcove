# Troubleshooting

Errors from the WPShip Receiver plugin have a code starting with `wpship_`.
An error **without** that prefix came from something in front of the plugin
(WordPress itself, a security plugin, ModSecurity, nginx, a proxy).

## Connecting

| What you see | Cause | Fix |
|---|---|---|
| `rest_no_route` / HTTP 404 on `/wp-json/wpship/v1/status` | Plugin not installed or not active | Install and activate WPShip Receiver |
| HTTP 404 on `/wp-json/` but the site works | Plain permalinks | WPShip falls back to `?rest_route=` automatically; if it still fails, set any non-plain permalink structure |
| After a publish the home page works but other pages show "not found" or another site | The web server's rewrite rules for the site's folder are missing (plugin 1.0.2 or older, or `.htaccess` cannot be written) | Update the plugin to 1.0.3 or newer, which rebuilds them after every publish and rollback. If the publish ends with a warning about `.htaccess`, open *Settings → Permalinks* in wp-admin and press *Save Changes*: WordPress shows the lines to add. On nginx without Apache, the server needs a `try_files` rule that falls back to `index.php` (Plesk and most hosts add it) |
| `wpship_https_required` | The request reached PHP over plain HTTP | Use the `https://` URL. If you do and a proxy hides HTTPS from PHP, add `define('WPSHIP_TRUST_FORWARDED_PROTO', true);` to `wp-config.php` |
| `wpship_bad_key` | The key was revoked, or typed wrongly | Create a new key in *Settings → WPShip* |
| `wpship_bad_signature` | Wrong secret, or the site's `AUTH_KEY`/`SECURE_AUTH_KEY` salts changed | Paste the connection string again; if the salts changed, create a new key |
| `wpship_clock_skew` | The computer's clock is more than 5 minutes off the server | Windows *Settings → Time & language → Date & time → Sync now*; on Linux turn on automatic date and time in your desktop's settings (or `timedatectl set-ntp true`) |
| `wpship_rate_limited` | 30 failed sign-ins from your IP in 5 minutes | Wait 15 minutes, then fix the key |
| HTTP 401/403 without `wpship_` | A security plugin, WAF or basic auth blocked it | Allow `/wp-json/wpship/v1/` in that tool (see Setup §1.3) |
| Certificate error | The site's TLS certificate is invalid or self-signed | Install a valid certificate in your control panel (Plesk: *SSL/TLS Certificates*, Let's Encrypt; cPanel: *SSL/TLS Status*, AutoSSL). WPShip never turns off certificate checks |

## Uploading

| What you see | Cause | Fix |
|---|---|---|
| HTTP 403 or 405 on chunk uploads | Host blocks `PUT` | WPShip retries with `POST` automatically; if both fail, check ModSecurity |
| HTTP 413 on chunks | A proxy or nginx body limit is lower than the chunk size | Raise `client_max_body_size` (Plesk: *Apache & nginx Settings*; on other hosts ask your host), or lower PHP `post_max_size` so the plugin uses smaller chunks |
| `wpship_too_large` | Package above `WPSHIP_MAX_PACKAGE_BYTES` (2 GiB) | Remove unused media/plugins in Studio, or raise the constant |
| `wpship_disk_full` | Not enough free space for package + staging + backup | Free space or raise the hosting account's disk quota |
| `wpship_busy` | Another deploy or rollback is running | Wait for it, or cancel it from the history list. A job idle for 60 minutes is cancelled automatically |
| `wpship_checksum_mismatch` / `wpship_invalid_package` | The upload was corrupted or altered in transit | Publish again; if it repeats, something on the network is changing the data |

## Applying

| What you see | Cause | Fix |
|---|---|---|
| Fails at *preflight* with a privileges message | The site's MySQL user can't create/drop/rename tables | Give the database user full rights on the database (Plesk: *Databases → User Management*; cPanel: *MySQL Databases → Add User To Database → ALL PRIVILEGES*) |
| Fails at *db_import* | The SQL dump contains something the importer does not accept (see PROTOCOL.md §5), or a statement is above `max_allowed_packet` | Check the log line; production is untouched. Report the statement type |
| Fails at any step before *swap* | See the log | Production was not touched; fix and publish again |
| Fails at *swap* with `reverted: true` | A rename failed | Production was restored. Check disk/permissions in the log |
| Site shows "We are updating this site." | A publish was interrupted during the few seconds of the swap | Open WPShip and resume. Or log in to WordPress as an administrator (administrators can still use the site and wp-admin) and click **Turn off maintenance mode now** under **Settings → WPShip**. Or wait: it clears itself after 30 minutes |
| Logged out after publishing | Users came from Studio | Log in with the Studio admin account, or publish with *keep production users* |
| Images or links still point to `localhost` | Data in a format the rewriter does not change (base64, or serialized data that could not be parsed) | The log has a warning with a count; fix those values in wp-admin |

## The desktop app on Linux

| What you see | Cause | Fix |
|---|---|---|
| "Secure storage isn't available", backend `basic_text` | No desktop keyring is running or unlocked, so there is nowhere safe to keep the secret | Install GNOME Keyring (`sudo apt install gnome-keyring`) or use KWallet on KDE, sign out and in again so it is unlocked, then restart WPShip. On a desktop that Electron does not recognize, start WPShip with `--password-store=gnome-libsecret` |
| "The saved secret for this target can't be decrypted" | The keyring was reset or replaced, so the key that encrypted the secret is gone | Edit the target and paste the connection string again |
| The AppImage closes at once with a message about the SUID sandbox or user namespaces | Ubuntu 23.10 and newer block the sandbox the AppImage uses | Install the `.deb` instead; it adds the AppArmor profile that allows it. Don't run WPShip with `--no-sandbox` |
| The AppImage says it needs FUSE | FUSE 2 is not installed | Install it (`sudo apt install libfuse2t64` on Ubuntu 24.04, `libfuse2` on older releases), or run it with `--appimage-extract-and-run` |
| No Studio sites are listed | Studio has not created `~/.studio/config.json` yet, or the sites live elsewhere | Open WordPress Studio once so it writes its site list, or use **Studio sites → Add a site folder** |

## Where the logs are

- **App**: each deployment's log is in the history view; files under `%APPDATA%\WPShip\logs` (on Linux `~/.config/WPShip/logs`).
- **Server**: `GET /wp-json/wpship/v1/deployments/{id}` returns the log lines;
  PHP errors go to the domain's error log (Plesk: *Logs*; cPanel: *Errors* or *Metrics → Errors*).
