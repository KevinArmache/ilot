'use client';

import { useIslandStore } from '@/components/island/store';

/**
 * Ouvre la boutique par-dessus l'île (un second appui la ferme).
 *
 * @param {{ label: string, className: string }} props
 */
export function ShopButton({ label, className }) {
  const open = useIslandStore((state) => state.panel === 'shop');
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => {
        // Un placement en cours s'arrête : un achat non posé attend dans « Poser mes achats ».
        const state = useIslandStore.getState();
        state.stopPlacing();
        state.openPanel(open ? null : 'shop');
      }}
      className={className}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4">
        <path
          d="M4 9h16l-1.5 10.5a1 1 0 0 1-1 .5h-11a1 1 0 0 1-1-.5zM8 9V7a4 4 0 0 1 8 0v2"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {label}
    </button>
  );
}
