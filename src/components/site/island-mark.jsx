import { ISLAND_MARK } from '@/lib/brand';

/**
 * Logo d'Îlot (petite île isométrique). Décoratif : le nom est toujours écrit à côté.
 *
 * @param {{ className?: string }} props
 */
export function IslandMark({ className = 'size-8' }) {
  return (
    <svg viewBox={ISLAND_MARK.viewBox} className={className} aria-hidden="true" focusable="false">
      {ISLAND_MARK.shapes.map(({ d, fill }) => (
        <path key={d} d={d} fill={fill} />
      ))}
    </svg>
  );
}
