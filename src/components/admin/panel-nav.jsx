'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * Navigation du panel (le lien de la rubrique ouverte est marqué).
 *
 * @param {{ label: string, links: { href: string, label: string }[] }} props
 */
export function PanelNav({ label, links }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="w-full">
      <ul className="flex gap-1 overflow-x-auto lg:flex-col">
        {links.map((link) => {
          const current = link.href === '/admin' ? pathname === '/admin' : pathname.startsWith(link.href);
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={current ? 'page' : undefined}
                className={`block rounded-[var(--radius-field)] px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  current ? 'bg-lagoon text-white' : 'text-ink hover:bg-white'
                }`}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
