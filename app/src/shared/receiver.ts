/**
 * The Shipcove Receiver plugin version this app ships with: the ZIP the
 * installers bundle (Save plugin ZIP) is built from plugin/ at the same commit.
 * test/receiver-version.test.ts fails when this and the plugin's header differ,
 * so bump both together (see .claude/skills/build-plugin-zip/).
 */
export const BUNDLED_RECEIVER_VERSION = '1.3.1';

/**
 * Compares two plugin versions like "1.1.0" and "1.10.2". Returns a negative
 * number when `a` is older, 0 when equal, a positive number when newer, and
 * null when either can't be read (then nothing is claimed about it).
 */
export function compareVersions(a: string, b: string): number | null {
  const parse = (v: string) => {
    const m = /^\s*v?(\d+)\.(\d+)(?:\.(\d+))?(-[0-9A-Za-z.-]+)?\s*$/.exec(v);
    if (!m) return null;
    return { parts: [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)], pre: m[4] ?? '' };
  };
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) {
    const d = x.parts[i]! - y.parts[i]!;
    if (d !== 0) return d;
  }
  // 1.2.0-beta comes before 1.2.0.
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

/** True when the plugin on the server is older than the one that comes with this app. */
export function isReceiverOutdated(serverVersion: string | undefined, bundled: string = BUNDLED_RECEIVER_VERSION): boolean {
  if (!serverVersion) return false;
  const order = compareVersions(serverVersion, bundled);
  return order !== null && order < 0;
}

/** How to put the newer plugin ZIP on the live site, in WordPress's own words. */
export const UPDATE_RECEIVER_STEPS =
  'In WordPress on the live site, go to Plugins › Add New Plugin › Upload Plugin, choose the ZIP and click Replace current with uploaded. Then test the connection again.';
