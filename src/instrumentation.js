// Exécuté une fois au démarrage du serveur Next.js.
// Vérifie les variables d'environnement : en production, un serveur mal configuré
// refuse de démarrer ; en développement, il démarre mais signale ce qui manque.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { parseServerEnv } = await import('./lib/env.js');
  try {
    parseServerEnv();
  } catch (error) {
    if (process.env.NODE_ENV === 'production') throw error;
    console.warn(`[env] ${error instanceof Error ? error.message : error}`);
  }
}
