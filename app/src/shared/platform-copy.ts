/**
 * Wording that depends on the operating system the app runs on. The renderer
 * learns the platform from appInfo(); these are plain functions so tests can
 * check every platform.
 */

/** What protects saved secrets, as it fits in "Encrypted with …". */
export function secretProtection(platform: string | undefined): string {
  switch (platform) {
    case 'win32':
      return 'your Windows account';
    case 'linux':
      return 'your desktop keyring';
    case 'darwin':
      return 'your macOS keychain';
    default:
      return "this computer's secure storage";
  }
}

/** How to get secure storage working, when the OS has none to offer. Empty when there is nothing to add. */
export function secureStorageFix(platform: string | undefined): string {
  if (platform === 'linux') {
    return 'Install a keyring such as GNOME Keyring or KWallet, sign in to your desktop so it is unlocked, then restart Shipcove.';
  }
  return '';
}
