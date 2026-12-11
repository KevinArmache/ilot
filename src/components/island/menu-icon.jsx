// Icônes du menu de l'île (traits de 24 px). Décoratives : le libellé est toujours écrit à côté.

const ICONS = {
  vault: 'M6 11V8a6 6 0 0 1 12 0v3M5 11h14v10H5zM12 15v2',
  shop: 'M4 9h16l-1.5 10.5a1 1 0 0 1-1 .5h-11a1 1 0 0 1-1-.5zM8 9V7a4 4 0 0 1 8 0v2',
  leaderboards: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3',
  payments: 'M7 20V4M3 8l4-4 4 4M17 4v16M13 16l4 4 4-4',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 0 1 4.9.7c0 1.7-2.4 2.3-2.4 3.8M12 17h.01',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  admin: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
};

/** Ligne du menu : icône, libellé, valeur éventuelle, chevron. */
export const menuRowClasses =
  'flex min-h-11 w-full items-center gap-3 rounded-[var(--radius-field)] px-2 py-1.5 text-left text-sm font-semibold text-lagoon-deep transition-colors duration-200 hover:bg-foam';

/** @param {{ name: keyof typeof ICONS }} props */
export function MenuIcon({ name }) {
  return (
    <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-foam text-lagoon">
      <svg viewBox="0 0 24 24" className="size-4">
        <path
          d={ICONS[name]}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function MenuChevron() {
  return (
    <span aria-hidden="true" className="text-mist">
      ›
    </span>
  );
}
