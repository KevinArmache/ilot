'use client';

import { useEffect } from 'react';

/**
 * Enregistre le service worker (en production) et marque le document quand l'application est
 * ouverte depuis l'écran d'accueil d'un iPhone (navigator.standalone), pour la variante CSS
 * `installed:`.
 *
 * @param {{ enabled: boolean }} props
 */
export function ServiceWorker({ enabled }) {
  useEffect(() => {
    if (/** @type {Navigator & { standalone?: boolean }} */ (navigator).standalone === true) {
      document.documentElement.classList.add('standalone');
    }
    if (!enabled || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/serwist/sw.js', { scope: '/', updateViaCache: 'none' }).catch((error) => {
      console.error('[pwa] service worker registration failed', error);
    });
  }, [enabled]);
  return null;
}
