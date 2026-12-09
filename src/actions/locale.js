'use server';

import { cookies } from 'next/headers';
import { hasLocale, LOCALE_COOKIE } from '@/i18n/config';

/**
 * Sélecteur FR / EN : mémorise la langue choisie. Next renvoie la page mise à jour
 * dans le même aller-retour (cookie modifié dans une Server Action).
 *
 * @param {FormData} formData
 */
export async function setLocaleAction(formData) {
  const locale = String(formData.get('locale') ?? '');
  if (!hasLocale(locale)) return;
  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
}
