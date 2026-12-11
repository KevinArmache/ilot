'use client';

import { useIslandStore } from './store';
import { MenuChevron, MenuIcon, menuRowClasses } from './menu-icon';

// Ligne du menu de l'île qui ouvre un panneau par-dessus l'île (boutique, classement) : le menu
// se referme pour laisser voir le panneau ; un second appui ferme le panneau.

/**
 * @param {{ panel: 'shop' | 'leaderboards', label: string }} props
 */
export function PanelButton({ panel, label }) {
  const open = useIslandStore((state) => state.panel === panel);
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={(event) => {
        event.currentTarget.closest('details')?.removeAttribute('open');
        // Un placement en cours s'arrête : un achat non posé attend dans « Poser mes achats ».
        const state = useIslandStore.getState();
        state.stopPlacing();
        state.openPanel(open ? null : panel);
      }}
      className={menuRowClasses}
    >
      <MenuIcon name={panel} />
      <span className="flex-1">{label}</span>
      <MenuChevron />
    </button>
  );
}
