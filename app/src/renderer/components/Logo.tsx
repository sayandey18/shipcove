import logoUrl from '../assets/shipcove-logo.svg';

/** The Shipcove logo (brand/shipcove-logo.svg). It keeps its own colours in both themes. */
export function Logo({ size, alt = '' }: { size: number; alt?: string }) {
  return <img src={logoUrl} width={size} height={size} alt={alt} draggable={false} className="shrink-0 select-none" />;
}
