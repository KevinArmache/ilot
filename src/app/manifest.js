import { defaultLocale } from '@/i18n/config';
import { loadTranslations } from '@/i18n/translations';
import { BRAND_COLORS } from '@/lib/brand';
import { SITE_NAME, THEME_COLOR } from '@/lib/site';

// Manifest de la PWA. L'installation obligatoire et le service worker arrivent en J5.
export default async function manifest() {
  const t = await loadTranslations(defaultLocale);
  return {
    id: '/',
    name: SITE_NAME,
    short_name: SITE_NAME,
    description: t.manifest.description,
    lang: defaultLocale,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: BRAND_COLORS.foam,
    theme_color: THEME_COLOR,
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
