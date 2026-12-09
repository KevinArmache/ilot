'use client';

import { recordGateEventAction } from '@/actions/pwa';

// Côté navigateur : mode installé, identifiant anonyme de l'appareil, mesure des portes.

const DEVICE_KEY = 'ilot-device';
const RECORDED_KEY = 'ilot-gate-events';

/** L'application est-elle ouverte depuis l'écran d'accueil ? */
export function isInstalled() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    /** @type {Navigator & { standalone?: boolean }} */ (navigator).standalone === true
  );
}

/** Identifiant tiré au hasard, propre à ce navigateur (jamais lié au compte). */
function deviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

/**
 * Compte un passage à une porte, une seule fois par appareil et par événement.
 *
 * @param {import('@/lib/pwa/gates').GateEventName} event
 * @param {import('@/lib/pwa/platform').DeviceOs} os
 */
export function recordGateEvent(event, os) {
  try {
    const recorded = new Set((localStorage.getItem(RECORDED_KEY) ?? '').split(',').filter(Boolean));
    if (recorded.has(event)) return;
    const id = deviceId();
    recordGateEventAction(event, id, os)
      .then(() => {
        recorded.add(event);
        localStorage.setItem(RECORDED_KEY, [...recorded].join(','));
      })
      .catch(() => {});
  } catch {
    // Stockage local indisponible (navigation privée) : la mesure est simplement perdue.
  }
}
