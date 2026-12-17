import type { StudioSite } from '../../shared/types';
import { avatarTone, siteInitials } from './site-avatar';

/** Two letters on a coloured square, as Studio shows its sites. */
export function SiteAvatar({ site, size }: { site: StudioSite; size: number }) {
  const letters = siteInitials(site.name);
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-md font-semibold ${avatarTone(site)}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      aria-hidden="true"
    >
      {letters}
    </span>
  );
}
