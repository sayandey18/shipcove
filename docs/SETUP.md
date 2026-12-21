# Shipcove setup guide

This guide is written for someone who doesn't write code. Follow the steps in
order. You do the setup once per website; after that, publishing is one button.

**What Shipcove does:** it copies a website you built in **WordPress Studio** on
your Windows or Linux computer to your live WordPress website, over a secure HTTPS
connection. It works with any host: **Plesk**, **cPanel** or another control
panel. You don't need SSH, FTP or a database tool.

**It has two parts:**

- **Shipcove** – a program you install on your Windows or Linux computer. You
  publish from here.
- **Shipcove Receiver** – a WordPress plugin you install once on your live site.
  It receives the upload, makes a backup of the live site first, and lets you
  undo a publish.

> **Read this first.** Publishing **replaces** the live site with the Studio
> site: pages, posts, settings, theme, plugins and images. Anything added
> directly on the live site since your last publish (comments, form entries,
> orders, new users) is overwritten. Shipcove always keeps a backup, so you can
> undo a publish (see [Undo a publish](#part-6--undo-a-publish-roll-back)).

---

## What you need before you start

- Access to your hosting control panel, such as **Plesk** or **cPanel** (the
  web address and login your host gave you).
- WordPress already **installed on the live website** (if not: in Plesk click
  **Websites & Domains → WordPress → Install**; in cPanel use **WordPress
  Toolkit** or **Softaculous**).
- The live website opens with **https://** and a padlock in the browser. If it
  doesn't, see [Part 1, step 4](#step-4--make-sure-the-site-has-https).
- **WordPress Studio** installed on your Windows PC or Linux computer with
  your site in it.
- The two Shipcove files:
  - `shipcove-receiver.zip` (the plugin)
  - the program for your computer: `Shipcove-Setup-<version>.exe` on Windows;
    on Linux `Shipcove-<version>-amd64.deb` (Debian, Ubuntu, Linux Mint, Pop!_OS)
    or `Shipcove-<version>-x86_64.AppImage` (other distributions).

  Where to get them: open the repository on GitHub, click **Releases** on the
  right-hand side, open the newest release and download both files under
  **Assets**. (If there is no release yet: click the **Actions** tab, open the
  newest green **CI** run, scroll to **Artifacts**, and download
  **shipcove-receiver-plugin** and **shipcove-windows-installer** (or
  **shipcove-linux-packages** on Linux). Each downloads
  as a `.zip`: right-click it → **Extract All**, and use the file inside.)

---

## Part 1 – Check your hosting settings (10 minutes)

The steps below use Plesk's menus. On **cPanel** the same settings are here:

| Step | In cPanel |
|---|---|
| 1 – Open the website | Log in to cPanel; the tools below are on its home page |
| 2 – PHP settings | **MultiPHP Manager** (PHP version) and **MultiPHP INI Editor** (the limits); some hosts call it **Select PHP Version** |
| 3 – Disk space | **Disk Usage**, or the statistics column on the right of the home page |
| 4 – HTTPS | **SSL/TLS Status**, then **Run AutoSSL** (free certificate) |
| 5 – Firewall | **ModSecurity**, switch it off for the domain while you publish |

Other control panels have the same settings under similar names. If you can't
find one, your host can change it for you.

### Step 1 – Open the website in your control panel

1. Log in to Plesk.
2. In the left menu click **Websites & Domains**.
3. Find your website's name in the list.

### Step 2 – Check the PHP settings

1. Under your website, click **PHP** (on some Plesk versions it is called
   **PHP Settings**; it may be under the **Dashboard** or **Hosting & DNS** tab).
2. Look for these settings and change any that are lower than shown.
   Click on the value to change it, or pick from the drop-down.

   | Setting | Set it to at least |
   |---|---|
   | PHP version (top of the page) | 8.1 or newer (7.4 works, but is old) |
   | `memory_limit` | `256M` |
   | `max_execution_time` | `60` |
   | `post_max_size` | `32M` |
   | `upload_max_filesize` | `32M` |

3. Scroll to the bottom and click **OK** (or **Apply**).

Lower values still work, publishing is just slower, because Shipcove sends the
site in smaller pieces.

### Step 3 – Check disk space

1. In Plesk, click **Websites & Domains**, then under your website look for
   **Disk usage** (or in the right-hand column: **Statistics**).
2. Make sure the free space is at least **three times** the size of your site.
   (Your Studio site's size: in Windows File Explorer, right-click the site's
   folder → **Properties** → **Size**. On Linux, right-click the folder in
   your file manager → **Properties**, or run `du -sh ~/Studio/<site>`.)

Shipcove needs this room for the upload, a working copy, and the backup of the
live site. It checks before it starts and tells you if space is short.

### Step 4 – Make sure the site has HTTPS

1. Under your website click **SSL/TLS Certificates**.
2. If no certificate is installed, click **Install** next to **Let's Encrypt**
   (free), tick the website's name, and click **Get it free**.
3. Open the website in your browser. The address must start with `https://`
   and show a padlock.

### Step 5 – Only if publishing later fails with "403" or "blocked"

The hosting firewall (Plesk's **Web Application Firewall**, cPanel's
**ModSecurity**) can block uploads. Skip this step unless
Shipcove shows an error that mentions **403** and the message does **not** start
with `shipcove_`.

1. Under your website click **Web Application Firewall**.
2. Choose **Detection only**, click **OK**, publish, then switch it back to **On**.

---

## Part 2 – Install the Shipcove Receiver plugin (5 minutes)

### Step 1 – Upload the plugin

1. Open your live site's admin: go to `https://your-site.com/wp-admin` and log in.
   (From Plesk: **Websites & Domains → WordPress → Log in**; from cPanel:
**WordPress Toolkit → Log in**.) If the site is in
   a folder of its domain, include the folder, for example
   `https://example.com/projects/your-site/wp-admin`. Sites in folders work the
   same way; each one needs its own copy of the plugin and its own access key.
2. In the left menu click **Plugins → Add New Plugin**.
3. Click the **Upload Plugin** button at the top.
4. Click **Choose File**, pick `shipcove-receiver.zip`, and click **Install Now**.
5. Click **Activate Plugin**.

### Step 2 – Create an access key

The access key lets your PC (and only your PC) publish to this site.

1. In the left menu click **Settings → Shipcove**. Check that the badge at the
   top says **Ready to receive deployments**. If it says there are problems,
   **Server checks** on the **Status** tab lists each one with what to do.
2. Open the **Access keys** tab. Type a name for the key, for example
   `Arun's laptop`, and click **Create access key**. (If the site already has
   keys, click **Create access key** first; a window asks for the name.)
3. A window **New access key – copy it now** opens. Click
   **Copy connection string** (the long line starting with `shipcove1.`). If the
   button doesn't work, click inside the box to select the whole text and
   press `Ctrl+C`.
4. Paste it somewhere safe for the next few minutes, such as a Notepad window.
   **It is shown only once.** Tick **I've copied the secret** and click
   **Done**. If you lose it, revoke the key on this page and create a new one.

> Treat this connection string like a password: anyone who has it can replace
> your website. Don't email it or put it in a shared document. Once Shipcove has
> saved it (Part 4), close Notepad without saving.

---

## Part 3 – Install Shipcove (3 minutes)

1. Double-click `Shipcove-Setup-<version>.exe`.
2. Windows may show a blue box **"Windows protected your PC"**. This appears
   because the installer isn't signed with a paid certificate yet. Click
   **More info**, check that the file is the one you downloaded from your own
   GitHub repository, then click **Run anyway**.
   [CODE-SIGNING.md](CODE-SIGNING.md) explains why and how to remove it.
3. Choose **Only for me** (no administrator password needed), click **Next**,
   keep the suggested folder, and click **Install**, then **Finish**.
4. Shipcove opens. Next time, open it from the **Start menu** or the desktop icon.

### On Linux instead

Shipcove keeps your website's secret in your desktop's keyring (GNOME Keyring,
or KWallet on KDE). Most desktops have one and unlock it when you sign in.

- **Debian, Ubuntu and their relatives** (Linux Mint, Pop!_OS): open a
  terminal in the folder with the download and run
  `sudo apt install ./Shipcove-<version>-amd64.deb`. Then open **Shipcove** from
  your applications menu.
- **Other distributions** (Fedora, Arch, openSUSE and others): run
  `chmod +x Shipcove-<version>-x86_64.AppImage` once, then double-click the file
  or run `./Shipcove-<version>-x86_64.AppImage`. Nothing is installed; keep the
  file wherever you like. On Ubuntu 23.10 or newer, use the `.deb` instead:
  Ubuntu blocks the AppImage's security sandbox.

Shipcove finds the sites WordPress Studio lists in `~/.studio/config.json`, the
same as on Windows, so your Studio sites (usually in `~/Studio`) appear by
themselves.

---

## Part 4 – Connect Shipcove to your website (2 minutes)

1. In Shipcove, click **Target hosts** in the left menu.
2. Click **Add target** (or **Add your first target** if you have none yet).
3. With the `shipcove1.` string copied, click **Paste** in the dashed
   **Paste the connection string** box at the top (or click the box and press
   `Ctrl+V`). The **Production URL**, **Key ID** and **Shared secret** boxes
   fill in by themselves, and the box says **Filled from connection string**.
4. In **Name**, type something you'll recognize, for example `Company site (production)`.
5. Click **Save target**.
6. Click **Test connection** on the new target. Its badge turns to
   **connected** and the line under it shows when it was checked. If you see
   **Connection test failed**, look the error up in
   [Troubleshooting](TROUBLESHOOTING.md).

The secret is stored encrypted with your Windows account (on Linux, in your
desktop keyring); Shipcove never shows
it again. You can add more websites the same way and pick one each time you publish.

---

## Part 5 – Publish

1. In WordPress Studio, make your changes as usual.
2. In Shipcove, click **Publish** in the left menu.
3. Under **From**, click **Choose** (or **Change**) and pick your
   Studio site. (Shipcove finds Studio sites by itself. If yours is missing,
   click **Studio sites** in the left menu and use **Add a site folder** with
   the site's folder, usually `C:\Users\<you>\Studio\<site-name>`.)
4. Under **To**, click **Choose** (or **Change**) and pick your website.
5. Look over **Before you publish**. Each line should have a green tick. If
   the connection test is old or failed, click **Test again**. The list also
   shows how much disk space the server had free at that test; a publish
   needs room for the upload, the unpacked files and a backup of the live
   site, about three times the site's size. Then click
   **Publish to live site** in the panel on the right and read the summary.
6. In the summary, **What to publish** starts at **Everything**. Choose
   **Files only** to send the themes, plugins, uploads and the other
   `wp-content` folders and leave the live database exactly as it is (posts,
   comments, orders and settings made on the live site stay; needs Shipcove
   Receiver 1.3.0). Choose **Database only** to send the posts, pages and
   settings and leave the live site's files as they are; a plugin or theme the
   live site doesn't have is turned off there by WordPress. The choice is not
   remembered: every publish starts at Everything. Rolling back a files-only
   publish puts back only the files, and a database-only one only the
   database.
7. **Keep production's user accounts** is **on** for your
   first publish to a website (recommended). The live site keeps its own logins and passwords, and only
   content, design, plugins and media come from Studio. Every post on the
   Studio site must then be written by a user who also exists on the live site
   (for most sites that is the one admin account). Turn it **off** only if the
   Studio site's logins should replace the live site's logins; the button then
   reads **Publish and replace users**. Shipcove remembers these switches
   (and any **Also keep from the live site** switches) for each website, so
   your next publish there starts the way you left it. (A files-only publish
   doesn't show these switches, since the live database stays as it is.)
   Click **Publish now** (or **Publish files now**, **Publish database now**).
8. Watch the progress. **Activity log** at the bottom shows each step in detail; its buttons copy it or save it to a file. **Keep Shipcove open until it says the publish is
   complete.** The live site is only offline for a few seconds near the end.

When it finishes, open your website and check it.

**Leave files out of a publish.** Some things in a Studio site don't belong
on the live site: old backups, design files, a folder of test images. Click
**Studio sites**, then **Don't publish…** next to the site, and write one
rule per line, from inside `wp-content`:

- `uploads/backups/` leaves out that folder.
- `*.psd` leaves out every file of that kind, wherever it is.
- `uploads/` leaves out the whole folder, so the live site keeps its own
  copy of it untouched.

Click **Save list**. The list is kept on this computer for that site and is
used by every publish from it; **What will be published** in the summary
shows what it leaves out. A file left out this way is removed from the live
site when the folder around it is replaced, unless the whole folder is on the
list. The list adds to a `.deployignore` file in the site's folder, if the
site has one (that file uses the same rules, written from the site's folder,
like `wp-content/uploads/backups/`).

**Publishing again is faster.** After the first publish of a site from
this computer, Shipcove uploads only the files that changed since then (with
Shipcove Receiver 1.3.0 or newer). The live site copies the rest from itself
and checks each one before anything goes live. If someone edited one of those
files on the live site in the meantime, the first try changes nothing and
Shipcove sends every file instead; the activity log says so. After a rollback
the next publish sends everything once. To always send every file, turn off
**Send only the files that changed** in **Settings**.

**After publishing**, log in to the live site's wp-admin with the **live
site's** username and password as before. (If you turned *Keep production's
user accounts* off, use your **Studio** username and password instead.)

What happens during a publish, in plain words:

| Step shown | What it means | Live site affected? |
|---|---|---|
| Export | Shipcove packs up the Studio site and converts its database for MySQL | No |
| Upload | The package is sent to your site in pieces, each one signed | No |
| Verify | The plugin checks every file arrived exactly as sent | No |
| Import, URLs | The new database is loaded on the side and `localhost` addresses are changed to your real address | No |
| Backup | A copy of the current live site is saved | No |
| Swap | The new site is switched in | Yes, a few seconds |
| Cleanup | Temporary files are removed | No |

If anything goes wrong **before** the Swap step, the live site is not touched
at all. If something goes wrong **during** the Swap, Shipcove puts the old site
back automatically.

---

## Part 6 – Undo a publish (roll back)

1. In Shipcove, click **History** in the left menu.
2. Pick your website in the box at the top right.
3. Find the publish you want to undo, click **Roll back** next to it, then
   click **Roll back now**.

This puts the site back exactly as it was **just before** that publish:
content, settings, theme, plugins and images. The undo itself is also backed
up, so you can undo the undo.

Shipcove keeps backups of the **3 most recent** publishes. Those show
**Backup kept**; for older ones the **Roll back** button is greyed out.

> Shipcove's backups are stored on the same server as your site. Keep your host's own
> backups switched on as well (Plesk: **Websites & Domains → Backup &
> Restore**; cPanel: **Backup** or **JetBackup**), in case the whole server has
> a problem.

---

## Part 6b – Copy the live site into Studio (pull)

Use this to work on a copy of what is live: posts, pages, settings, users,
themes, plugins and, if you want, images. It needs Shipcove Receiver 1.3.0 on
the live site and WordPress Studio on this computer.

1. In Shipcove, click **Studio sites** in the left menu.
2. Next to the Studio site to replace, click **Pull from live…**.
3. Pick the live site under **From**. Leave **Bring the live site's media** on
   to copy the uploads folder too, or turn it off to keep the Studio site's own.
4. Click **Replace the Studio site** and wait for the six steps to finish.

The Studio site keeps its own address: every link to the live site in the
database is changed to the Studio address. Log in to it with the **live** site's
username and password. Nothing on the live site changes.

Before it replaces anything, Shipcove keeps a copy of the Studio site (its
database, themes, plugins and uploads). To go back, open **Pull from live…**
on the same site and click **Undo that pull**. Only the last pull can be
undone, and each new pull replaces the kept copy.

> The Shipcove Receiver plugin is left out of the copy, and the live site's
> Shipcove settings and access keys are not copied.

---

## Part 7 – Updating Shipcove later

- **The plugin:** in wp-admin go to **Plugins → Add New Plugin → Upload Plugin**,
  choose the new `shipcove-receiver.zip`, click **Install Now**, then
  **Replace current with uploaded**. Your access keys and history are kept.
- **The Shipcove program:** open **Settings → Updates** (at the bottom of the
  left-hand column) and click **Check for updates**. Shipcove also checks by
  itself when it starts. When a new version is found, read what's new, click
  **Download update**, then **Restart to install**. Nothing downloads or
  installs until you click. If a publish is running, the restart waits until it
  finishes. Your saved websites are kept.
  - On Windows the new version installs quietly and Shipcove opens again.
  - With the `.deb` on Linux, your computer asks for your password to install it.
  - With the AppImage, the AppImage file is replaced with the new one.
- **If your Shipcove is older than the first version with automatic updates**,
  update it by hand once: on Windows run the new `Shipcove-Setup-<version>.exe`;
  on Linux install the new `.deb` the same way
  (`sudo apt install ./Shipcove-<version>-amd64.deb`), or replace the old
  AppImage with the new one. Your saved websites are kept.

---

## Moving from WPShip

Shipcove was called **WPShip** up to app 0.5.0 and plugin 1.0.6. Because the
names changed, Windows, Linux and WordPress treat Shipcove as a new program
instead of an update. Do these two things once:

**1. Replace the app.**

- **Windows:** uninstall WPShip first (**Settings → Apps → Installed apps →
  WPShip → Uninstall**). Then install `Shipcove-Setup-<version>.exe`. If you
  skip the uninstall, both stay installed side by side.
- **Debian or Ubuntu:** `sudo apt install ./Shipcove-<version>-amd64.deb`
  removes the `wpship` package and installs Shipcove in its place.
- **AppImage:** delete the WPShip AppImage and use the Shipcove one.

Uninstalling WPShip keeps its saved data. The first time Shipcove starts, it
copies your saved websites and settings from WPShip's folder
(`%APPDATA%\WPShip` on Windows, `~/.config/WPShip` on Linux) and leaves
that folder as it was. On Windows the saved secrets come along. On Linux the
desktop keyring stores them under the app's name, so Shipcove may not be able
to read them: if **Test connection** says the saved secret can't be read, click
**Edit** on that website and paste its secret (or connection string) again.

**2. Install Shipcove Receiver on each live site.**

1. Upload `shipcove-receiver-<version>.zip` (**Plugins → Add New Plugin →
   Upload Plugin**) and click **Activate**. It installs next to WPShip
   Receiver, not over it.
2. On activation it deactivates WPShip Receiver and copies its access keys,
   publish history and backups. Your existing connection strings keep
   working, and earlier publishes can still be rolled back. Large backups are
   copied a little at a time; **Settings → Shipcove** shows the progress.
3. WPShip Receiver's own data is not changed or deleted. Once you no longer
   need it, delete WPShip Receiver under **Plugins**: that removes only its
   own copy.

Until you have done both steps, nothing breaks: Shipcove Receiver also answers
the old WPShip app, and the Shipcove app accepts the old `wpship1.`
connection strings. A Shipcove app talking to a site that still has only WPShip
Receiver says so and asks you to install Shipcove Receiver.

If your `wp-config.php` has `define('WPSHIP_…')` lines, they keep working
(the `SHIPCOVE_` names below win when both are set). One exception needs
care: with `WPSHIP_DATA_DIR`, both plugins use the same folder, and deleting
WPShip Receiver deletes that folder. Change the line to `SHIPCOVE_DATA_DIR`
with a new folder before you delete WPShip Receiver.

---

## If you lose your laptop

In the live site's wp-admin open **Settings → Shipcove** and delete (revoke) that
laptop's key. Nobody can publish with it after that.

---

## Settings your web developer may want (optional)

Most sites need none of these. They go in `wp-config.php` (Plesk:
**Files → httpdocs → wp-config.php → Edit**; cPanel: **File Manager →
public_html → wp-config.php → Edit**), above the line
`/* That's all, stop editing! */`.

| Line to add | Effect |
|---|---|
| `define('SHIPCOVE_KEEP_BACKUPS', 5);` | Keep 5 backups instead of 3 |
| `define('SHIPCOVE_DATA_DIR', '/path/outside/web/root');` | Where uploads and backups are stored (default: the hosting account's `private` folder when there is one, as on Plesk) |
| `define('SHIPCOVE_TRUST_FORWARDED_PROTO', true);` | Only if Test connection says HTTPS is required although the site uses `https://` |

Never add `SHIPCOVE_ALLOW_INSECURE` on a live site.

The older `WPSHIP_…` names of these settings still work; when both are set,
the `SHIPCOVE_…` one is used.

See also: [Troubleshooting](TROUBLESHOOTING.md) · [Security notes](SECURITY.md) ·
[Known limitations](KNOWN-LIMITATIONS.md) · [How it is tested](TESTING.md)
