import { withSerwist } from '@serwist/turbopack';

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    agentFeedback: true,
    // forbidden() : un compte `user` qui ouvre /admin reçoit une vraie réponse 403.
    authInterrupts: true,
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
