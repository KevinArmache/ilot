import 'dotenv/config';
import { defineConfig, devices } from '@playwright/test';

// Tests de bout en bout (parcours principaux), sur ordinateur et sur mobile.
// Testés sur un build de production (plus léger et plus fidèle que le serveur de dev).
// Si un serveur tourne déjà sur le port 3000, il est réutilisé.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  expect: { timeout: 10_000 },
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'pnpm build && pnpm start',
    url: 'http://localhost:3000/robots.txt',
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
