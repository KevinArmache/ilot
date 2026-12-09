// Identité visuelle d'Îlot (module pur) : couleurs et logo.
// Le logo (une petite île isométrique avec un palmier) est décrit une seule fois ici
// et réutilisé par le composant IslandMark, le script d'icônes et l'image Open Graph.

export const BRAND_COLORS = Object.freeze({
  lagoon: '#0b6e75',
  lagoonDeep: '#073b4c',
  foam: '#f3fbf9',
  sand: '#f6e7c8',
  ink: '#0d2a33',
  coral: '#ff7a59',
});

// Dessin du logo, viewBox 0 0 32 32.
export const ISLAND_MARK = Object.freeze({
  viewBox: '0 0 32 32',
  shapes: [
    // socle de sable (faces gauche, droite, puis dessus)
    { d: 'M5 16 16 22v3L5 19Z', fill: '#e2bf82' },
    { d: 'M27 16 16 22v3l11-6Z', fill: '#c99a55' },
    { d: 'M16 10 27 16 16 22 5 16Z', fill: '#f6e7c8' },
    // plateau d'herbe
    { d: 'M16 12.5 22.5 16 16 19.5 9.5 16Z', fill: '#3fa66b' },
    // tronc du palmier
    { d: 'M16.6 16.4 17.4 16.4 18.6 7.6 17.8 7.4Z', fill: '#8a5a2b' },
    // palmes
    { d: 'M18.2 7.4Q22.4 5.8 25 9.2 21.6 7.8 18.2 7.4Z', fill: '#7ed957' },
    { d: 'M18.2 7.4Q13.8 5.2 11.2 8.4 14.8 7.2 18.2 7.4Z', fill: '#7ed957' },
    { d: 'M18.2 7.4Q20.2 2.8 23.6 2.8 20.4 4.8 18.2 7.4Z', fill: '#5cc46a' },
    { d: 'M18.2 7.4Q15.8 2.8 12.6 3.6 16 4.8 18.2 7.4Z', fill: '#5cc46a' },
  ],
});

/**
 * Logo en SVG autonome (pour src/app/icon.svg).
 *
 * @param {{ background?: string | null }} [options]
 * @returns {string}
 */
export function islandMarkSvg({ background = BRAND_COLORS.lagoon } = {}) {
  const backgroundRect = background ? `<rect width="32" height="32" rx="7" fill="${background}"/>` : '';
  const paths = ISLAND_MARK.shapes.map(({ d, fill }) => `<path d="${d}" fill="${fill}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ISLAND_MARK.viewBox}">${backgroundRect}${paths}</svg>`;
}
