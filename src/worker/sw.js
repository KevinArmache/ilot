import { CacheFirst, ExpirationPlugin, NetworkOnly, Serwist, StaleWhileRevalidate } from 'serwist';

// Service worker d'Îlot, assemblé par Serwist (src/app/serwist/[path]/route.js). Vérifié avec
// les types des workers (src/worker/jsconfig.json), pas ceux des pages.
// - Fichiers statiques (scripts, styles, polices, images) : en cache, pour ouvrir vite avec un
//   forfait internet petit et cher.
// - Pages et données (soldes, paiements) : toujours le réseau, jamais une copie ancienne ;
//   sans réseau, la page « Hors ligne ». L'île hors ligne viendra avec la scène 3D (J6).
// - Notifications push : affichage et ouverture de l'écran concerné.

/** @type {ServiceWorkerGlobalScope & { __SW_MANIFEST: (import('serwist').PrecacheEntry | string)[] | undefined }} */
const worker = /** @type {any} */ (self);

const serwist = new Serwist({
  precacheEntries: worker.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      matcher: /\/_next\/static\/.+\.(?:js|css|woff2)$/i,
      handler: new CacheFirst({
        cacheName: 'next-static',
        plugins: [new ExpirationPlugin({ maxEntries: 128, maxAgeSeconds: 30 * 86_400, maxAgeFrom: 'last-used' })],
      }),
    },
    {
      matcher: ({ sameOrigin, url }) => sameOrigin && /\.(?:png|svg|ico|webp|jpg|jpeg)$/i.test(url.pathname),
      handler: new StaleWhileRevalidate({
        cacheName: 'images',
        plugins: [new ExpirationPlugin({ maxEntries: 64, maxAgeSeconds: 30 * 86_400, maxAgeFrom: 'last-used' })],
      }),
    },
    { matcher: /.*/i, handler: new NetworkOnly() },
  ],
  fallbacks: {
    entries: [{ url: '/offline', matcher: ({ request }) => request.destination === 'document' }],
  },
});

serwist.addEventListeners();

worker.addEventListener('push', (event) => {
  /** @type {{ title?: string, body?: string, url?: string, tag?: string }} */
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    message = { body: event.data?.text() };
  }
  event.waitUntil(
    worker.registration.showNotification(message.title || 'Îlot', {
      body: message.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: message.tag,
      data: { url: message.url || '/island' },
    }),
  );
});

worker.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/island', worker.location.origin);
  event.waitUntil(
    (async () => {
      const windows = await worker.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === target.origin && 'focus' in client) {
          await client.focus();
          if ('navigate' in client) await client.navigate(target.href);
          return;
        }
      }
      await worker.clients.openWindow(target.href);
    })(),
  );
});

// Le navigateur a renouvelé l'abonnement : on enregistre le nouveau (session du joueur).
worker.addEventListener('pushsubscriptionchange', (event) => {
  const change =
    /** @type {Event & { oldSubscription?: PushSubscription, newSubscription?: PushSubscription, waitUntil: (p: Promise<unknown>) => void }} */ (
      event
    );
  change.waitUntil(
    (async () => {
      const subscription =
        change.newSubscription ??
        (change.oldSubscription
          ? await worker.registration.pushManager.subscribe(change.oldSubscription.options)
          : null);
      if (!subscription) return;
      await fetch('/api/push/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(subscription.toJSON()),
      });
    })(),
  );
});
