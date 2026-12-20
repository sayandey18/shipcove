/**
 * App updates: what the Settings › Updates screen shows. The main process owns
 * the updater (main/updater.ts) and pushes an UpdateState to the page whenever
 * it changes. The page never sees a download URL or any credential.
 */

/** How this copy of Shipcove was installed, which decides how an update installs. */
export type InstallKind = 'nsis' | 'appimage' | 'deb' | 'none';

export type UpdateStatus =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'up-to-date'; checkedAt: string }
  | { kind: 'available'; release: ReleaseSummary }
  | { kind: 'downloading'; release: ReleaseSummary; progress: DownloadProgress }
  | { kind: 'downloaded'; release: ReleaseSummary }
  | { kind: 'no-release'; checkedAt: string }
  | { kind: 'error'; during: 'check' | 'download' | 'install'; code: string; message: string; hint?: string; release?: ReleaseSummary };

export interface ReleaseSummary {
  version: string;
  /** ISO date, when GitHub gives one. */
  releaseDate?: string;
  /** Release notes as plain text (GitHub's HTML is turned into text in main). */
  notes: string;
  /** Size in bytes of the file this computer would download, when known. */
  size?: number;
  /** The release page on GitHub. */
  url: string;
}

export interface DownloadProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface UpdateState {
  currentVersion: string;
  installKind: InstallKind;
  /** False for a development build or an install type that can't replace itself. */
  canInstall: boolean;
  /** Why canInstall is false, in plain words. */
  unsupportedReason?: string;
  status: UpdateStatus;
  lastCheckedAt?: string;
  /** True while a publish or rollback runs: installing (restarting) waits for it. */
  installBlocked: boolean;
}

export const REPO_URL = 'https://github.com/sayandey18/shipcove';
export const LINKS = {
  repository: REPO_URL,
  documentation: `${REPO_URL}/tree/main/docs`,
  issues: `${REPO_URL}/issues`,
  releases: `${REPO_URL}/releases`,
  license: `${REPO_URL}/blob/main/LICENSE`,
} as const;

export function releasePageUrl(version: string): string {
  return `${REPO_URL}/releases/tag/v${encodeURIComponent(version)}`;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/**
 * GitHub release notes arrive as HTML (rendered Markdown) or as a list of
 * notes. The page shows them as plain text, so nothing from GitHub is ever
 * rendered as HTML.
 */
export function releaseNotesToText(notes: unknown, maxLength = 8000): string {
  let html = '';
  if (typeof notes === 'string') html = notes;
  else if (Array.isArray(notes))
    html = notes
      .map((n) => (n && typeof n === 'object' && typeof (n as { note?: unknown }).note === 'string' ? (n as { note: string }).note : ''))
      .filter(Boolean)
      .join('\n\n');
  // Remove script and style blocks, then every tag, until nothing changes, so
  // pieces like "<scr<script>ipt>" can't leave a tag behind.
  let previous: string;
  do {
    previous = html;
    html = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  } while (html !== previous);
  html = html
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|ul|ol|pre|blockquote|tr)>/gi, '\n')
    .replace(/<h[1-6][^>]*>/gi, '\n');
  do {
    previous = html;
    html = html.replace(/<[^>]*>/g, '');
  } while (html !== previous);
  const text = html
    // What is left is text: "<" here came from an escaped "&lt;" or a stray character, and the page shows it as text.
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (m, e: string) => {
      const k = e.toLowerCase();
      if (k.startsWith('#x')) return safeChar(parseInt(k.slice(2), 16), m);
      if (k.startsWith('#') && k !== '#39') return safeChar(parseInt(k.slice(1), 10), m);
      return ENTITIES[k] ?? m;
    })
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength).trimEnd()}…` : text;
}

function safeChar(code: number, fallback: string): string {
  return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : fallback;
}
