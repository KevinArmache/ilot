import { spawnSync } from 'node:child_process';
import { cacheLife } from 'next/cache';
import { createSerwistRoute } from '@serwist/turbopack';

// Service worker servi à /serwist/sw.js, assemblé par esbuild au moment de la compilation
// (Serwist pour Turbopack). Serwist ne prévoit pas cacheComponents : son GET fait de l'I/O
// (lecture de .next/static, esbuild), ce qui rendrait la route dynamique selon le hasard des
// processus de compilation. Le fichier est donc produit dans une fonction `use cache` : la
// route est toujours prérendue, et rien n'est assemblé sur le serveur en production (où
// .next/static et public/ ne sont pas dans la fonction).

// Version de la page « Hors ligne » mise en cache : le commit déployé.
const revision =
  process.env.VERCEL_GIT_COMMIT_SHA ||
  spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim() ||
  'dev';

const route = createSerwistRoute({
  swSrc: 'src/worker/sw.js',
  useNativeEsbuild: true,
  // Pré-chargé à l'installation : styles, polices, icônes et la page « Hors ligne ». Les
  // scripts se mettent en cache au premier usage (pas de téléchargement du panel d'admin).
  globPatterns: ['.next/static/**/*.{css,woff2}', 'public/**/*.{png,svg,ico}'],
  additionalPrecacheEntries: [{ url: '/offline', revision }],
});

const FILES = ['sw.js', 'sw.js.map'];

export function generateStaticParams() {
  return FILES.map((path) => ({ path }));
}

/** @param {string} path */
async function serwistFile(path) {
  'use cache';
  cacheLife('max');
  const response = await route.GET(new Request('http://localhost/serwist/'), { params: Promise.resolve({ path }) });
  return { body: await response.text(), type: response.headers.get('Content-Type') ?? 'text/plain' };
}

/**
 * @param {Request} _request
 * @param {{ params: Promise<{ path: string }> }} context
 */
export async function GET(_request, { params }) {
  const { path } = await params;
  if (!FILES.includes(path)) return new Response('Not found', { status: 404 });
  const file = await serwistFile(path);
  return new Response(file.body, {
    headers: {
      'Content-Type': file.type,
      // Le service worker contrôle tout le site, pas seulement /serwist/.
      'Service-Worker-Allowed': '/',
    },
  });
}
