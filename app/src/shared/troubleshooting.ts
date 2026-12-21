import { REPO_URL } from './updates';

/** docs/TROUBLESHOOTING.md on GitHub, where every section has its own link. */
export const TROUBLESHOOTING_URL = `${REPO_URL}/blob/main/docs/TROUBLESHOOTING.md`;

/**
 * Error codes with their own section in docs/TROUBLESHOOTING.md ("Errors the
 * app links to"), by the heading's anchor. A test checks every anchor against
 * the guide, so renaming a heading there fails until this is changed too.
 */
export const TROUBLESHOOTING_SECTIONS: Readonly<Record<string, string>> = Object.freeze({
  BUSY: 'busy',
  AUTH_FAILED: 'auth_failed',
  DISK_FULL: 'disk_full',
  PROTOCOL_MISMATCH: 'protocol_mismatch',
  PLUGIN_NOT_FOUND: 'plugin_not_found',
  PACKAGE_TOO_LARGE: 'package_too_large',
  NETWORK: 'network-and-timeout',
  TIMEOUT: 'network-and-timeout',
});

/** The guide's section for an error code, or null when it has none. */
export function troubleshootingUrl(code: string | undefined): string | null {
  const anchor = code && Object.prototype.hasOwnProperty.call(TROUBLESHOOTING_SECTIONS, code) ? TROUBLESHOOTING_SECTIONS[code] : undefined;
  return anchor ? `${TROUBLESHOOTING_URL}#${anchor}` : null;
}
