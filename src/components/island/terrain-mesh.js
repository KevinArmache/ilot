import { BufferAttribute, BufferGeometry, Color } from 'three';
import { COAST_WIDTH, PLATEAU_HEIGHT, seededRandom, terrainHeight } from '@/lib/island/terrain';

// Maillage du terrain de l'île, en anneaux autour du centre : plateau d'herbe, falaise de
// terre, plage, puis fond de la mer jusqu'au large. Couleurs de sommets (pas de texture à
// télécharger), légères variations tirées de la graine pour un rendu moins uniforme.

const GRASS_DARK = new Color('#548f34');
const GRASS_LIGHT = new Color('#6eae4a');
const DIRT = new Color('#8a5a3b');
const SAND = new Color('#ead7a4');
const WET_SAND = new Color('#cdb27a');
const SEABED = new Color('#b3a36f');
/** Fond du large : même couleur que le plan du fond de la mer, pour un raccord invisible. */
export const DEEP_SEABED = '#1d7f95';
const DEEP = new Color(DEEP_SEABED);

/** Distances au bord de l'eau des anneaux de la côte (négatif : sur terre). */
const COAST_RINGS = [-1.45, -1.38, -1.3, -1.2, -1.15, -0.95, -0.7, -0.45, -0.2, 0, 0.35, 0.8, 1.4, 2.2, 3.4, 5];

/**
 * @param {import('@/lib/island/terrain').Island} island
 * @param {{ segments: number }} options
 */
export function terrainGeometry(island, { segments }) {
  const random = seededRandom(island.seed ^ 0x5bd1e995);
  const plateauRings = Math.max(3, Math.ceil(island.radius / 2.2));
  const ringCount = plateauRings + COAST_RINGS.length;
  const positions = [0, PLATEAU_HEIGHT, 0];
  const colors = [GRASS_DARK.r, GRASS_DARK.g, GRASS_DARK.b];
  const phase = random() * Math.PI * 2;
  const tint = new Color();

  for (let segment = 0; segment < segments; segment += 1) {
    const angle = (segment / segments) * Math.PI * 2;
    const shore = island.shoreAt(angle);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let ring = 1; ring <= ringCount; ring += 1) {
      const distance =
        ring <= plateauRings
          ? ((shore - COAST_WIDTH) * ring) / plateauRings
          : shore + COAST_RINGS[ring - plateauRings - 1];
      let height = terrainHeight(distance, shore);
      const fromShore = shore - distance;
      const noise = random();
      if (fromShore >= COAST_WIDTH - 0.05) {
        // Taches d'herbe douces (selon la position, pas un tirage par sommet : pas de rayures).
        const x = cos * distance;
        const z = sin * distance;
        const patch =
          0.5 + 0.3 * Math.sin(x * 0.7 + phase) * Math.cos(z * 0.6 - phase) + 0.2 * Math.sin((x + z) * 0.31);
        tint.copy(GRASS_DARK).lerp(GRASS_LIGHT, Math.min(1, Math.max(0, patch)));
      } else if (fromShore >= 1.15) {
        tint.copy(DIRT).lerp(GRASS_DARK, fromShore > 1.4 ? 0.6 : 0);
        height += (noise - 0.5) * 0.03;
      } else if (fromShore >= 0.15) {
        tint.copy(SAND).lerp(WET_SAND, 1 - fromShore / 1.15);
        height += (noise - 0.5) * 0.015;
      } else {
        // Sable mouillé, sable du lagon, puis le bleu du large.
        if (-fromShore < 2) tint.copy(WET_SAND).lerp(SEABED, -fromShore / 2);
        else tint.copy(SEABED).lerp(DEEP, Math.min(1, (-fromShore - 2) / 3));
        height += (noise - 0.5) * 0.04;
      }
      positions.push(cos * distance, height, sin * distance);
      colors.push(tint.r, tint.g, tint.b);
    }
  }

  /** @param {number} segment @param {number} ring */
  const vertex = (segment, ring) => 1 + (segment % segments) * ringCount + (ring - 1);
  const indices = [];
  for (let segment = 0; segment < segments; segment += 1) {
    indices.push(0, vertex(segment + 1, 1), vertex(segment, 1));
    for (let ring = 1; ring < ringCount; ring += 1) {
      const a = vertex(segment, ring);
      const b = vertex(segment + 1, ring);
      const c = vertex(segment, ring + 1);
      const d = vertex(segment + 1, ring + 1);
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Anneau d'écume le long du rivage.
 *
 * @param {import('@/lib/island/terrain').Island} island
 * @param {{ segments: number }} options
 */
export function foamGeometry(island, { segments }) {
  const positions = [];
  const phases = [];
  for (let segment = 0; segment <= segments; segment += 1) {
    const angle = (segment / segments) * Math.PI * 2;
    const shore = island.shoreAt(angle);
    for (const [offset, edge] of [
      [-0.1, 0],
      [0.45, 1],
    ]) {
      positions.push(Math.cos(angle) * (shore + offset), 0.015, Math.sin(angle) * (shore + offset));
      phases.push(angle, edge);
    }
  }
  const indices = [];
  for (let segment = 0; segment < segments; segment += 1) {
    const a = segment * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('phase', new BufferAttribute(new Float32Array(phases), 2));
  geometry.setIndex(indices);
  return geometry;
}
