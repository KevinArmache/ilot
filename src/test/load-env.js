import { config } from 'dotenv';

// Tests d'intégration : charge le .env local (base Neon, Upstash Redis).
// Les tests créent des comptes de test aléatoires et les suppriment à la fin.
config({ quiet: true });

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL manquant : renseigne la base Neon dans .env');
}
