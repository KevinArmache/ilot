import { defaultLocale } from '@/i18n/config';
import defaultTranslations from '@/i18n/translations/fr.json';
import { OG_SIZE, renderOgImage } from '@/views/og-image';

// Image de partage de /, dans la langue par défaut (les robots n'ont pas de cookie).
export const alt = defaultTranslations.og.alt;
export const size = OG_SIZE;
export const contentType = 'image/png';

export default function OpengraphImage() {
  return renderOgImage(defaultLocale);
}
