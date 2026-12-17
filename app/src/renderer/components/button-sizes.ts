export type Size = 'sm' | 'md' | 'lg';

/**
 * Button heights and text. Every size uses the normal body text (14 px) except
 * `sm`; `lg` (the hero "Publish to live site") is taller, not bigger text.
 */
export const BUTTON_SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-small gap-1.5 rounded-lg',
  md: 'h-9 px-3.5 text-body gap-2 rounded-lg',
  lg: 'h-12 px-6 text-body gap-2.5 rounded-lg',
};
