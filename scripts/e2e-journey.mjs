// Lance la base PGlite des parcours, puis Playwright sur un build de production branché
// dessus (port 3100, pour ne jamais réutiliser un serveur de développement relié à Neon).
// Un parcours à la fois : la base PGlite n'a qu'une connexion, plusieurs parcours en même
// temps font attendre chaque page plus que le délai des tests.
import { spawn } from 'node:child_process';

const DB_PORT = 5433;
const APP_PORT = 3100;
const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?connection_limit=1`;

const database = spawn(process.execPath, ['scripts/e2e-database.mjs'], {
  env: { ...process.env, E2E_DB_PORT: String(DB_PORT) },
  stdio: ['ignore', 'pipe', 'inherit'],
});

await new Promise((resolve, reject) => {
  database.on('exit', (code) => reject(new Error(`e2e database exited with code ${code}`)));
  database.stdout.on('data', (chunk) => {
    process.stdout.write(chunk);
    if (String(chunk).includes('e2e database ready')) resolve(undefined);
  });
});

const playwright = spawn(
  process.execPath,
  ['node_modules/@playwright/test/cli.js', 'test', 'e2e/journey.spec.js', '--workers=1', ...process.argv.slice(2)],
  {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      DIRECT_URL: databaseUrl,
      E2E_PORT: String(APP_PORT),
      BETTER_AUTH_URL: `http://localhost:${APP_PORT}`,
      NEXT_PUBLIC_SITE_URL: `http://localhost:${APP_PORT}`,
      E2E_JOURNEY: '1',
      PAYMENT_PROVIDER: 'test',
      // Jamais de vrai e-mail vers les adresses du parcours (@ilot.test) : une variable déjà
      // définie, même vide, n'est pas remplacée par celle du fichier .env.
      SMTP_HOST: '',
      EMAIL_FROM: '',
    },
    stdio: 'inherit',
  },
);

playwright.on('exit', (code) => {
  database.removeAllListeners('exit');
  database.kill('SIGTERM');
  process.exit(code ?? 1);
});
