import { withSerwist } from '@serwist/turbopack';

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    agentFeedback: true,
    // forbidden() : un compte `user` qui ouvre /admin reçoit une vraie réponse 403.
    authInterrupts: true,
    // Pages rendues à chaque requête (session, langue lue dans un cookie) : la vérification
    // « navigation instantanée » de next dev ne porte que sur les segments qui exportent `instant`.
    instantInsights: { validationLevel: 'manual-warning' },
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Serwist (service worker de la PWA, J5) : garde esbuild hors du paquet serveur.
export default withSerwist(nextConfig);
