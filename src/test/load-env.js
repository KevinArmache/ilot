import { config } from 'dotenv';

// Tests d'intégration : charge le .env local (branche Neon development, Redis Docker).
// Refuse de tourner contre une base qui ressemble à la production.
config({ quiet: true });

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL manquant : renseigne l'URL de la branche Neon development dans .env");
}

const fs = await import('node:fs');
if (fs.existsSync('.env.neon-prod')) {
  const production = fs
    .readFileSync('.env.neon-prod', 'utf8')
    .match(/^DATABASE_URL=(.+)$/m)?.[1]
    ?.trim();
  if (production && production === process.env.DATABASE_URL) {
    throw new Error("Les tests d'intégration ne tournent jamais sur la base de production.");
  }
}
