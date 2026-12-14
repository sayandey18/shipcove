import { app, session, shell, type WebContents } from 'electron';
import { pathToFileURL } from 'node:url';

/**
 * Locks down the renderer: no new windows, no navigation away from the app,
 * no permission prompts, no webviews. External https links open in the
 * default browser instead.
 */
export function hardenApp(rendererIndex: string): void {
  const appUrl = pathToFileURL(rendererIndex).href;

  app.on('web-contents-created', (_event, contents: WebContents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (isSafeExternal(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      if (url !== appUrl && !url.startsWith(`${appUrl}#`)) event.preventDefault();
    });
    contents.on('will-redirect', (event) => event.preventDefault());
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
  });
}

function isSafeExternal(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Only our own page may call IPC. */
export function isTrustedSender(frameUrl: string | undefined, rendererIndex: string): boolean {
  if (!frameUrl) return false;
  const appUrl = pathToFileURL(rendererIndex).href;
  return frameUrl === appUrl || frameUrl.startsWith(`${appUrl}#`) || frameUrl.startsWith(`${appUrl}?`);
}
