// Génère les icônes d'Îlot à partir du logo (src/lib/brand.js) :
// icon.svg, favicon.ico (16/32/48), apple-icon.png, les PNG du manifest et le logo des e-mails.
// Usage : pnpm icons:generate
import { writeFile } from 'node:fs/promises';
import { createElement as h } from 'react';
import { ImageResponse } from 'next/og.js';
import { BRAND_COLORS, ISLAND_MARK, islandMarkSvg } from '../src/lib/brand.js';

/**
 * @param {number} size
 * @param {{ padding?: number, radius?: number, background?: string | null }} [options]
 */
function islandIcon(size, { padding = 0.12, radius = 0.22, background = BRAND_COLORS.lagoon } = {}) {
  const inner = Math.round(size * (1 - padding * 2));
  return h(
    'div',
    {
      style: {
        width: size,
        height: size,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        ...(background ? { background } : {}),
        borderRadius: Math.round(size * radius),
      },
    },
    h(
      'svg',
      { width: inner, height: inner, viewBox: ISLAND_MARK.viewBox },
      ...ISLAND_MARK.shapes.map(({ d, fill }, index) => h('path', { key: index, d, fill })),
    ),
  );
}

/**
 * @param {number} size
 * @param {{ padding?: number, radius?: number, background?: string | null }} [options]
 */
async function png(size, options) {
  const response = new ImageResponse(islandIcon(size, options), { width: size, height: size });
  return Buffer.from(await response.arrayBuffer());
}

// Fichier ICO contenant des images PNG (format accepté par tous les navigateurs modernes)
/** @param {{ size: number, data: Buffer }[]} images */
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
}

const faviconSizes = [16, 32, 48];
const faviconImages = await Promise.all(
  faviconSizes.map(async (size) => ({ size, data: await png(size, { padding: 0.04, radius: 0.2 }) })),
);

await writeFile('src/app/icon.svg', `${islandMarkSvg()}\n`);
await writeFile('src/app/favicon.ico', ico(faviconImages));
await writeFile('src/app/apple-icon.png', await png(180, { padding: 0.14, radius: 0 }));
await writeFile('public/icon-192.png', await png(192));
await writeFile('public/icon-512.png', await png(512));
await writeFile('public/icon-maskable-512.png', await png(512, { padding: 0.24, radius: 0 }));
// Logo des e-mails : l'île seule sur fond transparent, comme dans l'en-tête du site.
// Affichée en 48 px, dessinée en 144 px pour rester nette sur les écrans haute densité.
await writeFile('public/email-logo.png', await png(144, { padding: 0, radius: 0, background: null }));

console.log('Icônes générées : src/app/icon.svg, favicon.ico, apple-icon.png, public/icon-*.png, public/email-logo.png');
