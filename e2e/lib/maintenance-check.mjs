// Maintenance mode on a real WordPress target, driven over HTTPS the way a
// browser does it: visitors get the maintenance page, an administrator can
// log in, reach Settings > Shipcove and press "Turn off maintenance mode now".
// Also checks that an older guard in mu-plugins is replaced on an admin visit.
// Runs before the deploy and leaves maintenance mode off.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WP = '/var/www/html';
const FLAG = `${WP}/wp-content/shipcove-maintenance.flag`;
const GUARD = `${WP}/wp-content/mu-plugins/shipcove-guard.php`;

export async function runMaintenanceChecks({ execIn, targetUrl, caFile, adminLogin, adminPassword, checks, log }) {
  const check = (name, ok, detail = '') => {
    checks.push({ name, status: ok ? 'pass' : 'fail', detail });
    log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
    return ok;
  };
  const sh = (cmd) => execIn('target', ['bash', '-c', cmd], { quiet: true, allowFail: true });
  const jarDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shipcove-e2e-cookies-'));
  const jar = path.join(jarDir, 'cookies.txt');

  // curl keeps TLS verification on and trusts only the e2e CA. No redirects
  // are followed, so each answer is checked as WordPress sent it.
  const http = (route, { cookies = false, form = null } = {}) => {
    const argv = ['-sS', '--cacert', caFile, '-D', '-', '-o', '-'];
    if (cookies) argv.push('-b', jar, '-c', jar);
    if (form) for (const [k, v] of Object.entries(form)) argv.push('--data-urlencode', `${k}=${v}`);
    argv.push(`${targetUrl}${route}`);
    const out = spawnSync('curl', argv, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const text = out.stdout || '';
    const split = text.search(/\r?\n\r?\n/);
    const head = split >= 0 ? text.slice(0, split) : text;
    const body = split >= 0 ? text.slice(split).trimStart() : '';
    const status = Number((head.match(/^HTTP\/\S+\s+(\d+)/) || [])[1] || 0);
    const location = (head.match(/^location:\s*(.+)$/im) || [])[1]?.trim() || '';
    return { status, location, body, error: out.status === 0 ? '' : out.stderr };
  };
  const flagOn = () => sh(`date +%s > ${FLAG} && chown www-data:www-data ${FLAG}`);
  const flagExists = () => sh(`test -f ${FLAG}`).status === 0;

  try {
    // Log in while the site is normal. wp-login.php wants its test cookie first.
    http('/wp-login.php', { cookies: true });
    const login = http('/wp-login.php', {
      cookies: true,
      form: { log: adminLogin, pwd: adminPassword, 'wp-submit': 'Log In', redirect_to: `${targetUrl}/wp-admin/`, testcookie: '1' },
    });
    check('maintenance: administrator can log in (setup)', login.status === 302 && /wp-admin/.test(login.location), `HTTP ${login.status} ${login.location}`);

    // An older guard is replaced when an administrator opens wp-admin.
    sh(`printf '%s\\n' '<?php' '/* old Shipcove guard */' > ${GUARD} && chown www-data:www-data ${GUARD}`);
    const dash = http('/wp-admin/', { cookies: true });
    const guardNow = sh(`cat ${GUARD}`).stdout || '';
    check('older maintenance guard in mu-plugins is updated on an admin visit', dash.status === 200 && guardNow.includes('shipcove_guard_check_user') && !guardNow.includes('old Shipcove guard'), `HTTP ${dash.status}, guard ${guardNow.length} bytes`);

    flagOn();
    const visitor = http('/');
    check('maintenance: visitors get the maintenance page', visitor.status === 503 && visitor.body.includes('We are updating this site.'), `HTTP ${visitor.status}`);
    const anonAdmin = http('/wp-admin/options-general.php?page=shipcove-receiver');
    check('maintenance: wp-admin without a login goes to the login page', anonAdmin.status === 302 && anonAdmin.location.includes('/wp-login.php'), `HTTP ${anonAdmin.status} ${anonAdmin.location}`);
    const loginPage = http('/wp-login.php');
    check('maintenance: the login page still works', loginPage.status === 200 && loginPage.body.includes('name="log"'), `HTTP ${loginPage.status}`);

    const adminHome = http('/wp-admin/', { cookies: true });
    check('maintenance: administrator can use wp-admin and is told maintenance is on', adminHome.status === 200 && adminHome.body.includes('Shipcove maintenance mode is on.'), `HTTP ${adminHome.status}`);
    const adminSite = http('/', { cookies: true });
    check('maintenance: administrator can view the site', adminSite.status === 200 && !adminSite.body.includes('We are updating this site.'), `HTTP ${adminSite.status}`);

    const settings = http('/wp-admin/options-general.php?page=shipcove-receiver', { cookies: true });
    const nonce = (settings.body.match(/name="_wpnonce" value="([0-9a-f]+)"/) || [])[1];
    check('maintenance: administrator can open Settings > Shipcove and see the turn-off button', settings.status === 200 && settings.body.includes('Turn off maintenance mode now') && !!nonce, `HTTP ${settings.status}`);
    if (nonce) {
      const off = http('/wp-admin/options-general.php?page=shipcove-receiver', {
        cookies: true,
        form: { _wpnonce: nonce, _wp_http_referer: '/wp-admin/options-general.php?page=shipcove-receiver', shipcove_action: 'maintenance_off', submit: 'Turn off maintenance mode now' },
      });
      check('maintenance: "Turn off maintenance mode now" turns it off', off.status === 200 && off.body.includes('Maintenance mode turned off.') && !flagExists(), `HTTP ${off.status}, flag ${flagExists() ? 'still there' : 'gone'}`);
      const after = http('/');
      check('maintenance: visitors see the site again', after.status === 200 && !after.body.includes('We are updating this site.'), `HTTP ${after.status}`);
    }

    // Settings > Shipcove has four tabs; each opens as a plain link, and an
    // unknown tab falls back to Status.
    const page = '/wp-admin/options-general.php?page=shipcove-receiver';
    const tabs = [
      ['', 'Status', 'Server checks'],
      ['&tab=keys', 'Access keys', 'Each computer that publishes to this site'],
      ['&tab=maintenance', 'Maintenance', 'What visitors see'],
      ['&tab=deployments', 'Deployments', 'Recent deployments'],
      ['&tab=nonsense', 'Status', 'Server checks'],
    ];
    for (const [query, label, text] of tabs) {
      const r = http(`${page}${query}`, { cookies: true });
      const current = new RegExp(`aria-current="page">\\s*${label}\\s*<`).test(r.body);
      check(`settings page: ${query || 'default'} opens the ${label} tab`, r.status === 200 && current && r.body.includes(text), `HTTP ${r.status}, current tab ${current ? 'right' : 'wrong'}`);
    }

    // The site owner's own maintenance page text, set on the Maintenance tab
    // while maintenance mode is on: visitors see it at once, and "Use
    // Shipcove's wording" puts the default back.
    flagOn();
    const maintTab = http(`${page}&tab=maintenance`, { cookies: true });
    const textNonce = (maintTab.body.match(/name="_wpnonce" value="([0-9a-f]+)"/) || [])[1];
    check('maintenance text: the Maintenance tab has the wording form', maintTab.status === 200 && maintTab.body.includes('Your own wording') && !!textNonce, `HTTP ${maintTab.status}`);
    if (textNonce) {
      const form = { _wpnonce: textNonce, _wp_http_referer: `${page}&tab=maintenance`, shipcove_action: 'maintenance_text' };
      const saved = http(`${page}&tab=maintenance`, {
        cookies: true,
        form: { ...form, shipcove_maint_title: 'Back in a moment <b>soon</b>', shipcove_maint_message: 'New menu coming.', submit: 'Save text' },
      });
      check('maintenance text: saving it says so', saved.status === 200 && saved.body.includes('Maintenance page text saved.'), `HTTP ${saved.status}`);
      const own = http('/');
      check(
        'maintenance text: visitors see the site owner\'s heading and message, as plain text',
        own.status === 503 && own.body.includes('<h1>Back in a moment soon</h1>') && own.body.includes('New menu coming.') && !own.body.includes('We are updating this site.'),
        `HTTP ${own.status}`,
      );
      const reset = http(`${page}&tab=maintenance`, { cookies: true, form: { ...form, shipcove_reset: '1' } });
      const back = http('/');
      check(
        'maintenance text: "Use Shipcove\'s wording" puts the default back',
        reset.status === 200 && back.status === 503 && back.body.includes('We are updating this site.'),
        `HTTP ${reset.status} then ${back.status}`,
      );
    }
    sh(`rm -f ${FLAG}`);
  } catch (err) {
    check('maintenance mode checks ran', false, String(err && err.message ? err.message : err));
  } finally {
    sh(`rm -f ${FLAG}`);
    fs.rmSync(jarDir, { recursive: true, force: true });
  }
}
