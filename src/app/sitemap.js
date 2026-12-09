import { getSiteUrl, PUBLIC_PATHS } from '@/lib/site';

// Pages publiques indexables (une URL par page, sans préfixe de langue).
export default function sitemap() {
  const base = getSiteUrl();
  return PUBLIC_PATHS.map((path) => ({
    url: `${base}${path || '/'}`,
    changeFrequency: /** @type {const} */ ('weekly'),
    priority: path === '' ? 1 : 0.5,
  }));
}
