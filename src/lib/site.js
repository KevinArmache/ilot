// Réglages du site (module pur).
// "Îlot" est un nom de travail (point ouvert n° 5) : il n'est écrit qu'ici et
// dans les fichiers de traduction.
export const SITE_NAME = 'Îlot';

// Nom de l'application installée, sous l'icône et dans la recherche du téléphone : sans accent,
// pour que taper « ilot » la trouve (certains téléphones tiennent compte des accents).
export const APP_LABEL = 'Ilot';

// Couleur de la barre du navigateur et de l'écran de lancement de la PWA.
export const THEME_COLOR = '#0b6e75';

// URL publique absolue, sans slash final.
export function getSiteUrl() {
  const fromEnv = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
  return fromEnv.replace(/\/+$/, '');
}

// Chemins publics indexables (identiques dans toutes les langues).
export const PUBLIC_PATHS = ['', '/sign-up', '/sign-in'];

// Chemins jamais indexés (espace joueur, liens personnels, panel).
export const PRIVATE_PATHS = [
  '/admin',
  '/api/',
  '/island',
  '/onboarding',
  '/forgot-password',
  '/reset-password',
  '/deposit',
  '/withdraw',
  '/payments',
  '/vault',
  '/help',
  '/account',
  '/leaderboards',
  '/friends',
];
