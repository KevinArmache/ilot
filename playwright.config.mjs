import 'dotenv/config';
import { defineConfig, devices } from '@playwright/test';

// Tests de bout en bout (parcours principaux), sur ordinateur et sur mobile.
// Testés sur un build de production (plus léger et plus fidèle que le serveur de dev).
// Si un serveur tourne déjà sur le port 3000, il est réutilisé.
// Le parcours complet (e2e/journey.spec.js) tourne à part, sur une base PGlite et le port 3100 :
// `pnpm test:e2e:journey` (scripts/e2e-journey.mjs).
const port = Number(process.env.E2E_PORT ?? 3000);
// Les parcours testent l'application elle-même : portes d'installation et de notifications
// coupées (un navigateur de test n'est jamais « installé »).
process.env.PWA_GATES = 'off';
const journey = process.env.E2E_JOURNEY === '1';

export default defineConfig({
  testDir: './e2e',
  testIgnore: journey ? [] : ['journey.spec.js'],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `pnpm build && pnpm start -p ${port}`,
    url: `http://localhost:${port}/robots.txt`,
    reuseExistingServer: !process.env.CI && !journey,
    timeout: 300_000,
  },
});
