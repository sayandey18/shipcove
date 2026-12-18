// WordPress in a subfolder of a domain that holds other sites
// (https://example.com/projects/<site>/), as on many Plesk and cPanel servers.
//
// The subfolder site starts on Plain permalinks with no .htaccess of its own,
// so URLs it does not answer itself fall to the parent folder's site or to a
// server 404. After a deployment, pretty links (a post, a page, a custom post
// type and its archive) must be served by the subfolder site straight away,
// with no "Save Changes" under Settings → Permalinks. The same after a
// rollback, even when the site's .htaccess lost its WordPress block in between,
// and the host's own rules in .htaccess must stay.

import { httpsGet } from './checks.mjs';

const CUSTOM_MARK = 'Header set X-Shipcove-E2E-Custom keep';

export async function runSubfolderChecks(o) {
  const { engine, sitePath, sourceUrl, caFile, log, checks, url, dir } = o;
  const check = (name, ok, detail = '') => {
    checks.push({ name: `subfolder: ${name}`, status: ok ? 'pass' : 'fail', detail });
    log(`${ok ? 'PASS' : 'FAIL'} subfolder: ${name}${detail ? ` — ${detail}` : ''}`);
    return ok;
  };

  let credentials;
  try {
    credentials = o.setup();
    check('second site installed in a subfolder with the receiver plugin', credentials.url.replace(/\/$/, '') === url, credentials.url);
  } catch (err) {
    check('second site installed in a subfolder with the receiver plugin', false, String(err.message || err));
    return;
  }
  const rewriteBase = `RewriteBase ${new URL(url).pathname.replace(/\/?$/, '/')}`;
  const apiLink = `${url}/wp-json/`;

  // Each URL must be answered by the subfolder site itself (its REST API link
  // is in every page head), with the content that proves which page it is.
  const pages = [
    ['post', '/hello-from-studio/', 'Hello from Studio'],
    ['page', '/about-studio-source/', 'marker-from-studio'],
    ['custom post type', '/books/studio-field-guide/', 'book-marker-from-studio'],
    ['custom post type archive', '/books/', 'Studio Field Guide'],
  ];
  const linksWork = (when) => {
    for (const [what, path, marker] of pages) {
      const res = httpsGet(`${url}${path}`, caFile);
      const body = res.body.toString();
      check(
        `${when}: ${what} pretty link works with no manual flush`,
        res.status === 200 && body.includes(apiLink) && body.includes(marker),
        `HTTP ${res.status} ${path}${body.includes(apiLink) ? '' : ' (not served by the subfolder site)'}`,
      );
    }
  };

  // Before: a Plain-permalink production site, with only the host's own rules.
  o.customOnlyHtaccess(dir);

  let first;
  try {
    first = await engine.deploy({ sitePath, sourceUrl, credentials, preserveUsers: false });
    check('deploy reports success', first.ok === true, first.summary || '');
  } catch (err) {
    const message = String(err.message || err);
    if (/^v2\./.test(o.sqlitePlugin || '') && message.startsWith('DB_UNSUPPORTED')) {
      checks.push({ name: 'subfolder: deploy of a legacy-driver SQLite site', status: 'known-limitation', detail: 'needs WordPress Studio\'s CLI (see docs/KNOWN-LIMITATIONS.md)' });
      log('KNOWN LIMITATION subfolder: deploy of a legacy-driver SQLite site');
      return;
    }
    check('deploy reports success', false, message);
    return;
  }
  // The engine returns warnings on the result; the desktop app on its outcome.
  const warnings = first.warnings || first.outcome?.warnings || [];
  check('deploy has no permalink warning', !warnings.some((w) => /permalink|rewrite rules/i.test(w)), warnings.join(' | '));
  let ht = o.readHtaccess(dir);
  check('after deploy: .htaccess has the WordPress block for the subfolder', ht.includes('# BEGIN WordPress') && ht.includes(rewriteBase), rewriteBase);
  check('after deploy: the host\'s own .htaccess rules are kept', ht.includes(CUSTOM_MARK));
  linksWork('after deploy');

  // A second deployment, then lose the WordPress block, then roll back: the
  // rollback must bring the links back by itself.
  let second;
  try {
    second = await engine.deploy({ sitePath, sourceUrl, credentials, preserveUsers: false });
    check('second deploy reports success', second.ok === true, second.summary || '');
  } catch (err) {
    check('second deploy reports success', false, String(err.message || err));
    return;
  }
  o.customOnlyHtaccess(dir);
  const broken = httpsGet(`${url}/books/studio-field-guide/`, caFile);
  check('setup: without the WordPress block the subfolder site does not answer pretty links', !broken.body.toString().includes(apiLink), `HTTP ${broken.status}`);
  try {
    const rb = await engine.rollback({ credentials, deployment: second });
    check('rollback reports success', rb.ok === true, rb.summary || '');
  } catch (err) {
    check('rollback reports success', false, String(err.message || err));
    return;
  }
  ht = o.readHtaccess(dir);
  check('after rollback: .htaccess has the WordPress block for the subfolder', ht.includes('# BEGIN WordPress') && ht.includes(rewriteBase), rewriteBase);
  check('after rollback: the host\'s own .htaccess rules are kept', ht.includes(CUSTOM_MARK));
  linksWork('after rollback');
}
