import { defaultLocale } from '@/i18n/config';
import { loadTranslations } from '@/i18n/translations';
import { BRAND_COLORS } from '@/lib/brand';
import { APP_LABEL, THEME_COLOR } from '@/lib/site';

// Manifest de la PWA : installée, elle s'ouvre directement sur l'île (section 6.1). Son nom est
// sans accent pour que la recherche du téléphone la trouve en tapant « ilot ».
export default async function manifest() {
  const t = await loadTranslations(defaultLocale);
  return {
    id: '/',
    name: APP_LABEL,
    short_name: APP_LABEL,
    description: t.manifest.description,
    lang: defaultLocale,
    start_url: '/island',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: BRAND_COLORS.foam,
    theme_color: THEME_COLOR,
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
