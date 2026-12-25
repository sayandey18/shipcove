# Security notes

## What protects a deployment

- **HTTPS only.** The plugin refuses API calls that did not arrive over HTTPS.
  The app always verifies the server's certificate.
- **HMAC-SHA256 on every request.** Each request is signed with the key's
  secret over the method, route, timestamp, a one-time nonce and the SHA-256 of
  the body (see [PROTOCOL.md](PROTOCOL.md) §2). The secret itself is never sent.
  Requests more than 5 minutes old, or reusing a nonce, are refused.
- **Brute-force limit.** 30 failed authentications from one IP in 5 minutes
  block that IP for 15 minutes.
- **Package checks before anything changes.** The whole package's SHA-256, then
  every file's SHA-256 against `checksums.sha256`. Paths with `..`, absolute
  paths, symlinks, files outside `wp-content/`, executable files in `uploads/`,
  and zip bombs (size, entry count and compression-ratio limits) are refused.
- **Restricted SQL.** The database file is parsed by the plugin, not executed as-is.
  Only `DROP TABLE`, `CREATE TABLE`, `INSERT` and `REPLACE` statements for tables
  with the site's own prefix and literal values are run (no `GRANT`, `LOAD DATA`,
  triggers, procedures or `SELECT`). A few harmless session statements such as
  `SET`, lock/unlock, transaction markers and `ALTER TABLE ... DISABLE/ENABLE KEYS`
  are ignored. Import goes into temporary tables first.
- **Serialized data is never unserialized.** URL replacement parses PHP
  serialized strings without `unserialize()`, so no PHP objects are created.
- **Backups outside the web root** where the hosting account has a `private` folder next to the web root (Plesk does);
  otherwise protected and stored as `.php` files that exit immediately.

## What you are trusting

- **Anyone with a valid key can replace the whole site**, including installing
  any plugin (which means running code on the server). Treat the connection
  string like an admin password. Create one key per computer and revoke keys
  you no longer use.
- The secret is stored on the server encrypted with keys derived from the
  site's WordPress salts. Someone who can read `wp-config.php` and the database
  can recover it. That person already controls the site.
- On Windows the secret is encrypted with DPAPI for your Windows account. On
  Linux it is encrypted with a key kept in your desktop keyring (GNOME Keyring
  or KWallet); Shipcove refuses to save secrets when no keyring is available.
  Malware running as you can still read it.
- The Studio site is the source of truth: a compromised local site becomes a
  compromised production site on the next publish.

## Recommendations

- Keep the default HTTPS-only behavior; never set `SHIPCOVE_ALLOW_INSECURE` on a live site.
- Keep your host's backups (or another off-site backup) as well: Shipcove's backups
  live on the same server and are pruned to the 3 most recent.
- If you publish with production users replaced by Studio's, make sure the
  Studio admin password is a strong one, because it becomes the production password.
- Revoke the key in *Settings → Shipcove* if a laptop is lost.

## Reporting a problem

Open a private security advisory on the repository rather than a public issue.
