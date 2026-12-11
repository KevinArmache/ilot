'use client';

import { useEffect, useRef } from 'react';

/**
 * Menu de l'île (élément details) : se referme quand on choisit un lien, qu'on touche ailleurs
 * (l'île) ou qu'on appuie sur Échap. Sans cela, il resterait ouvert au retour sur l'île : Next
 * garde en mémoire les écrans déjà visités.
 *
 * @param {{ className?: string, children: import('react').ReactNode }} props
 */
export function IslandMenu({ className, children }) {
  const ref = useRef(/** @type {HTMLDetailsElement | null} */ (null));

  useEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    /** @param {PointerEvent} event */
    const onPointerDown = (event) => {
      if (menu.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    /** @param {KeyboardEvent} event */
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || !menu.open) return;
      menu.open = false;
      menu.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <details
      ref={ref}
      className={className}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('a')) event.currentTarget.open = false;
      }}
    >
      {children}
    </details>
  );
}
