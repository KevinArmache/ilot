'use client';

import { useIslandStore } from './store';

// Bouton flottant qui ouvre un panneau par-dessus l'île (boutique, classement) ; un second
// appui le ferme.

const ICONS = {
  shop: 'M4 9h16l-1.5 10.5a1 1 0 0 1-1 .5h-11a1 1 0 0 1-1-.5zM8 9V7a4 4 0 0 1 8 0v2',
  leaderboards: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3',
};

/**
 * @param {{ panel: 'shop' | 'leaderboards', label: string, className: string }} props
 */
export function PanelButton({ panel, label, className }) {
  const open = useIslandStore((state) => state.panel === panel);
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => {
        // Un placement en cours s'arrête : un achat non posé attend dans « Poser mes achats ».
        const state = useIslandStore.getState();
        state.stopPlacing();
        state.openPanel(open ? null : panel);
      }}
      className={className}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4">
        <path
          d={ICONS[panel]}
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
