import { COAST_WIDTH, createIsland, seededRandom } from '@/lib/island/terrain';

// Miniature fixe d'une île dans les classements (section 3.6) : même côte que l'île en 3D
// (même graine), vue de trois quarts, avec la maison de son niveau. Aucune visite possible.

const SIZE = { width: 64, height: 44 };
const CENTER = { x: 32, y: 24 };
const SQUASH = 0.55;
const SAMPLES = 40;
const FIT = 29;

/**
 * Contour de l'île à une distance donnée du bord.
 *
 * @param {ReturnType<typeof createIsland>} island
 * @param {number} scale
 * @param {number} inset
 */
function outline(island, scale, inset) {
  const points = [];
  for (let index = 0; index < SAMPLES; index += 1) {
    const angle = (index / SAMPLES) * Math.PI * 2;
    const distance = Math.max(0.2, island.shoreAt(angle) - inset) * scale;
    points.push(
      `${(CENTER.x + Math.cos(angle) * distance).toFixed(1)},${(CENTER.y + Math.sin(angle) * distance * SQUASH).toFixed(1)}`,
    );
  }
  return points.join(' ');
}

/**
 * Maison selon le niveau : de la cabane au gratte-ciel (plus haut avec les étages en plus).
 *
 * @param {{ level: string, extraFloors: number }} props
 */
function House({ level, extraFloors }) {
  const x = CENTER.x;
  const base = CENTER.y + 2;
  if (level === 'cabin' || level === 'house' || level === 'villa') {
    const width = level === 'cabin' ? 6 : level === 'house' ? 8 : 12;
    const height = level === 'cabin' ? 4 : 5;
    return (
      <g>
        <rect
          x={x - width / 2}
          y={base - height}
          width={width}
          height={height}
          fill="#fbf4e4"
          stroke="#7a5a3a"
          strokeWidth="0.6"
        />
        <path
          d={`M${x - width / 2 - 1} ${base - height}L${x} ${base - height - 4}L${x + width / 2 + 1} ${base - height}Z`}
          fill="#ff7a59"
        />
        <rect x={x - 1} y={base - 2.5} width="2" height="2.5" fill="#7a5a3a" />
      </g>
    );
  }
  const width = level === 'building' ? 8 : 6;
  const height = level === 'building' ? 10 : level === 'tower' ? 14 : 17 + Math.min(extraFloors, 5);
  const floors = Math.floor(height / 3);
  return (
    <g>
      <rect
        x={x - width / 2}
        y={base - height}
        width={width}
        height={height}
        fill="#e8f4f6"
        stroke="#073b4c"
        strokeWidth="0.6"
      />
      {Array.from({ length: floors }, (_, index) => (
        <line
          key={index}
          x1={x - width / 2 + 1}
          x2={x + width / 2 - 1}
          y1={base - 2 - index * 3}
          y2={base - 2 - index * 3}
          stroke="#14a3a0"
          strokeWidth="0.8"
        />
      ))}
      {level === 'skyscraper' ? (
        <line x1={x} x2={x} y1={base - height} y2={base - height - 3} stroke="#073b4c" strokeWidth="0.6" />
      ) : null}
    </g>
  );
}

/**
 * @param {{ seed: number, bigCount: number, level: string, extraFloors: number, className?: string }} props
 */
export function IslandThumb({ seed, bigCount, level, extraFloors, className }) {
  const island = createIsland(seed, bigCount);
  let widest = 0;
  for (let index = 0; index < SAMPLES; index += 1) {
    widest = Math.max(widest, island.shoreAt((index / SAMPLES) * Math.PI * 2));
  }
  const scale = FIT / widest;
  // Quelques arbres, placés selon la graine : plus nombreux sur une grande île.
  const random = seededRandom(seed ^ 0x5bd1e995);
  const trees = Array.from({ length: Math.min(6, 2 + bigCount) }, () => {
    const angle = random() * Math.PI * 2;
    const distance = (0.45 + random() * 0.35) * (island.shoreAt(angle) - COAST_WIDTH) * scale;
    return { x: CENTER.x + Math.cos(angle) * distance, y: CENTER.y + Math.sin(angle) * distance * SQUASH };
  }).sort((one, other) => one.y - other.y);

  return (
    <svg viewBox={`0 0 ${SIZE.width} ${SIZE.height}`} aria-hidden="true" className={className}>
      <ellipse cx={CENTER.x} cy={CENTER.y + 1} rx="31.5" ry="19" fill="#bfe9f1" />
      <polygon points={outline(island, scale, 0)} fill="#f6e7c8" stroke="#e2bf82" strokeWidth="0.6" />
      <polygon points={outline(island, scale, COAST_WIDTH)} fill="#5fb36f" />
      {trees
        .filter((tree) => Math.abs(tree.x - CENTER.x) > 5 || tree.y > CENTER.y + 3)
        .map((tree, index) => (
          <g key={index}>
            <line x1={tree.x} x2={tree.x} y1={tree.y} y2={tree.y - 3} stroke="#7a5a3a" strokeWidth="0.7" />
            <circle cx={tree.x} cy={tree.y - 3.5} r="1.9" fill="#2f8f5b" />
          </g>
        ))}
      <House level={level} extraFloors={extraFloors} />
    </svg>
  );
}
