import type { StudioSite } from '../../shared/types';

const AVATAR_TONES = ['bg-primary text-on-primary', 'bg-info text-on-primary', 'bg-success text-on-primary'];

/** The avatar colour for a site, the same in the sidebar, the frame header and this list. */
export function avatarTone(site: StudioSite): string {
  if (site.database === 'unknown') return 'bg-warning text-on-primary';
  let h = 0;
  for (const c of site.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length]!;
}

/** Up to two letters for a site's avatar: the first letters of the first two words, or the first two letters of one word. */
export function siteInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const letters = words.length > 1 ? [...words[0]!][0]! + [...words[1]!][0]! : [...words[0]!].slice(0, 2).join('');
  return letters.toUpperCase();
}
