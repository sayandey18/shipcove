# Troubleshooting

Errors from the Shipcove Receiver plugin have a code starting with `shipcove_`.
An error **without** that prefix came from something in front of the plugin
(WordPress itself, a security plugin, ModSecurity, nginx, a proxy).

## Connecting

| What you see | Cause | Fix |
|---|---|---|
| `rest_no_route` / HTTP 404 on `/wp-json/shipcove/v1/status` | Plugin not installed or not active, or the site still has only WPShip Receiver (the plugin's old name) | Install and activate Shipcove Receiver; it takes over WPShip Receiver's keys and backups ([Moving from WPShip](SETUP.md#moving-from-wpship)) |
| "The saved secret for this target can't be decrypted" right after moving from WPShip on Linux | The keyring keeps saved secrets under the app's name, which changed | Edit the target and paste its secret (or connection string) again |
| Settings → Shipcove says copying from WPShip Receiver stopped | Not enough disk space for a copy of the old backups, or a file could not be copied | Free some space; it carries on when you open the page again. Rolling back a publish whose backup is not copied yet answers "still being copied" |
| HTTP 404 on `/wp-json/` but the site works | Plain permalinks | Shipcove falls back to `?rest_route=` automatically; if it still fails, set any non-plain permalink structure |
| After a publish the home page works but other pages show "not found" or another site | The web server's rewrite rules for the site's folder are missing (plugin 1.0.2 or older, or `.htaccess` cannot be written) | Update the plugin to 1.0.3 or newer, which rebuilds them after every publish and rollback. If the publish ends with a warning about `.htaccess`, open *Settings → Permalinks* in wp-admin and press *Save Changes*: WordPress shows the lines to add. On nginx without Apache, the server needs a `try_files` rule that falls back to `index.php` (Plesk and most hosts add it) |
| `shipcove_https_required` | The request reached PHP over plain HTTP | Use the `https://` URL. If you do and a proxy hides HTTPS from PHP, add `define('SHIPCOVE_TRUST_FORWARDED_PROTO', true);` to `wp-config.php` |
| `shipcove_bad_key` | The key was revoked, or typed wrongly | Create a new key in *Settings → Shipcove* |
| `shipcove_bad_signature` | Wrong secret, or the site's `AUTH_KEY`/`SECURE_AUTH_KEY` salts changed | Paste the connection string again; if the salts changed, create a new key |
| `shipcove_clock_skew` | The computer's clock is more than 5 minutes off the server | Windows *Settings → Time & language → Date & time → Sync now*; on Linux turn on automatic date and time in your desktop's settings (or `timedatectl set-ntp true`) |
| `shipcove_rate_limited` | 30 failed sign-ins from your IP in 5 minutes | Wait 15 minutes, then fix the key |
| HTTP 401/403 without `shipcove_` | A security plugin, WAF or basic auth blocked it | Allow `/wp-json/shipcove/v1/` in that tool (see Setup §1.3) |
| Certificate error | The site's TLS certificate is invalid or self-signed | Install a valid certificate in your control panel (Plesk: *SSL/TLS Certificates*, Let's Encrypt; cPanel: *SSL/TLS Status*, AutoSSL). Shipcove never turns off certificate checks |

## Uploading

| What you see | Cause | Fix |
|---|---|---|
| HTTP 403 or 405 on chunk uploads | Host blocks `PUT` | Shipcove retries with `POST` automatically; if both fail, check ModSecurity |
| HTTP 413 on chunks | A proxy or nginx body limit is lower than the chunk size | Raise `client_max_body_size` (Plesk: *Apache & nginx Settings*; on other hosts ask your host), or lower PHP `post_max_size` so the plugin uses smaller chunks |
| `shipcove_too_large` | Package above `SHIPCOVE_MAX_PACKAGE_BYTES` (2 GiB) | Remove unused media/plugins in Studio, or raise the constant |
| `shipcove_disk_full` | Not enough free space for package + staging + backup | Free space or raise the hosting account's disk quota |
| `shipcove_busy` | Another deploy or rollback is running, or one was left unfinished (the app closed or lost its connection) | Wait for it, or open **History**: an unfinished job has **Resume** (finishes it from where it stopped) and, if it hasn't started changing the live site, **Cancel job**. A job idle for 60 minutes that hasn't started applying is cancelled automatically; one that has started applying waits for **Resume** |
| `shipcove_checksum_mismatch` / `shipcove_invalid_package` | The upload was corrupted or altered in transit | Publish again; if it repeats, something on the network is changing the data |

## Applying

| What you see | Cause | Fix |
|---|---|---|
| Fails at *preflight* with a privileges message | The site's MySQL user can't create/drop/rename tables | Give the database user full rights on the database (Plesk: *Databases → User Management*; cPanel: *MySQL Databases → Add User To Database → ALL PRIVILEGES*) |
| Fails at *db_import* | The SQL dump contains something the importer does not accept (see PROTOCOL.md §5), or a statement is above `max_allowed_packet` | Check the log line; production is untouched. Report the statement type |
| Fails at any step before *swap* | See the log | Production was not touched; fix and publish again |
| Fails at *swap* with `reverted: true` | A rename failed | Production was restored. Check disk/permissions in the log |
| Site shows "We are updating this site." | A publish was interrupted during the few seconds of the swap | Open Shipcove, go to **History** and click **Resume** on the unfinished job. Or log in to WordPress as an administrator (administrators can still use the site and wp-admin) and click **Turn off maintenance mode now** under **Settings → Shipcove**. Or wait: it clears itself after 30 minutes |
| Logged out after publishing | Users came from Studio | Log in with the Studio admin account, or publish with *keep production users* |
| Images or links still point to `localhost` | Data in a format the rewriter does not change (base64, or serialized data that could not be parsed) | The log has a warning with a count; fix those values in wp-admin |

## Starting the desktop app

| What you see | Cause | Fix |
|---|---|---|
| A box titled "Shipcove could not start", then Shipcove closes | Something failed while the app was starting; the box shows the error | Open Shipcove again. If it keeps happening, report the message in the box on the issue tracker |
| Your Settings choices are back to their defaults, and the data folder has a `settings.json.corrupt-<number>` file | The settings file (`%APPDATA%\Shipcove\settings.json`, on Linux `~/.config/Shipcove/settings.json`) could not be read, so Shipcove kept it under that name and started from the defaults | Set your choices again in **Settings**. The kept file is only for inspection; you can delete it. Saved target hosts are in a separate file and are not affected |

## The desktop app on Linux

| What you see | Cause | Fix |
|---|---|---|
| "Secure storage isn't available", backend `basic_text` | No desktop keyring is running or unlocked, so there is nowhere safe to keep the secret | Install GNOME Keyring (`sudo apt install gnome-keyring`) or use KWallet on KDE, sign out and in again so it is unlocked, then restart Shipcove. On a desktop that Electron does not recognize, start Shipcove with `--password-store=gnome-libsecret` |
| "The saved secret for this target can't be decrypted" | The keyring was reset or replaced, so the key that encrypted the secret is gone | Edit the target and paste the connection string again |
| The AppImage closes at once with a message about the SUID sandbox or user namespaces | Ubuntu 23.10 and newer block the sandbox the AppImage uses | Install the `.deb` instead; it adds the AppArmor profile that allows it. Don't run Shipcove with `--no-sandbox` |
| The AppImage says it needs FUSE | FUSE 2 is not installed | Install it (`sudo apt install libfuse2t64` on Ubuntu 24.04, `libfuse2` on older releases), or run it with `--appimage-extract-and-run` |
| No Studio sites are listed | Studio has not created `~/.studio/config.json` yet, or the sites live elsewhere | Open WordPress Studio once so it writes its site list, or use **Studio sites → Add a site folder** |

## Updates (Settings → Updates)

| What you see | Code | Cause | Fix |
|---|---|---|---|
| "Couldn't check for updates", Shipcove couldn't reach GitHub | `UPDATE_NETWORK` | No internet, or a firewall or proxy blocks `github.com` | Check the connection and try again. Updates need `github.com` and `objects.githubusercontent.com` over HTTPS |
| "GitHub is limiting requests" | `UPDATE_RATE_LIMITED` | Too many requests to GitHub from this network | Try again in an hour |
| "No updates found" | | The newest release on GitHub has no update files for this computer (releases before automatic updates had none), or **Include test releases** is off and there is no full release yet | Download the newest version from the Releases page by hand once, or turn **Include test releases** on |
| "The download didn't match its checksum" | `UPDATE_CHECKSUM` | The file changed on the way or on GitHub | Try again. If it keeps happening, download the new version from the Releases page and report it |
| "Couldn't download the update" | `UPDATE_DOWNLOAD_FAILED` | The download stopped | Try again; nothing was installed |
| "Couldn't install the update" | `UPDATE_INSTALL_FAILED` | On Linux the password prompt was closed, or the AppImage's folder can't be written | Try again and enter your password, move the AppImage to a folder you own, or install the new version by hand |
| "Restart waits for the publish to finish" | `RUN_IN_PROGRESS` | A publish or rollback is running | Wait for it to finish; the button turns back on by itself |
| "Updates can't be installed from here" | | A development build, an unpacked AppImage, or a Linux package other than the `.deb` | Download new versions from the Releases page |

## Where the logs are

- **App**: the **Activity log** at the bottom of a publish or rollback. The app
  keeps it only until you close the run or quit Shipcove, so use **Save the log
  to a file** (the download button next to **Copy the log**) to keep it or to
  attach it to a bug report. The file starts with the Shipcove version and your
  system, and the target's secret is removed from it. Update checks and downloads are logged by the main process with the prefix `[updater]`; start Shipcove from a terminal to see them.
- **Server**: `GET /wp-json/shipcove/v1/deployments/{id}` returns the log lines;
  PHP errors go to the domain's error log (Plesk: *Logs*; cPanel: *Errors* or *Metrics → Errors*).
