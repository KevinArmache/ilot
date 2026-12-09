'use client';

import { useEffect } from 'react';
import { refreshPaymentAction } from '@/actions/payments';

const INTERVAL_MS = 4_000;
const MAX_DURATION_MS = 15 * 60_000;

/**
 * Tant que le paiement attend la réponse de l'opérateur, redemande son statut au serveur.
 * Le solde ne change à l'écran qu'avec la réponse du serveur (jamais d'affichage optimiste).
 *
 * @param {{ paymentId: string }} props
 */
export function PaymentRefresher({ paymentId }) {
  useEffect(() => {
    const startedAt = Date.now();
    let busy = false;
    const timer = setInterval(async () => {
      if (Date.now() - startedAt > MAX_DURATION_MS) return clearInterval(timer);
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        await refreshPaymentAction(paymentId);
      } finally {
        busy = false;
      }
    }, INTERVAL_MS);
    return () => clearInterval(timer);
  }, [paymentId]);
  return null;
}
