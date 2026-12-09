import 'server-only';

import { cache } from 'react';
import { cookies } from 'next/headers';
import { LOCALE_COOKIE, resolveLocale } from './config.js';
import { loadTranslations } from './translations.js';

// Langue de la requête : cookie choisi avec le sélecteur, sinon le français.
export const getLocale = cache(async () => {
  const cookieStore = await cookies();
  return resolveLocale(cookieStore.get(LOCALE_COOKIE)?.value);
});

export async function getTranslations() {
  return loadTranslations(await getLocale());
}
