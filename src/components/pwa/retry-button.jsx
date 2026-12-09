'use client';

import { buttonClasses } from '@/components/ui/button';

/** Recharge la page demandée (écran « Pas de connexion »). @param {{ label: string }} props */
export function RetryButton({ label }) {
  return (
    <button type="button" onClick={() => window.location.reload()} className={buttonClasses({ className: 'mt-8' })}>
      {label}
    </button>
  );
}
