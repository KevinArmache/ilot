import Link from 'next/link';

/**
 * Carte d'un écran de compte : titre, phrase d'introduction, formulaire, liens en pied.
 *
 * @param {{
 *   title: string,
 *   lead?: string,
 *   wide?: boolean,
 *   footer?: import('react').ReactNode,
 *   children: import('react').ReactNode,
 * }} props
 */
export function AccountView({ title, lead, wide = false, footer, children }) {
  return (
    <div className={`w-full ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
      <div className="rounded-[var(--radius-card)] border border-line bg-white/90 p-6 shadow-[0_30px_60px_-40px_rgb(7_59_76/0.45)] backdrop-blur sm:p-10">
        <h1 className="text-3xl font-extrabold tracking-tight text-lagoon-deep sm:text-4xl">{title}</h1>
        {lead ? <p className="mt-3 leading-relaxed text-mist">{lead}</p> : null}
        <div className="mt-8">{children}</div>
      </div>
      {footer ? <div className="mt-6 space-y-2 text-center text-sm text-mist">{footer}</div> : null}
    </div>
  );
}

/**
 * Lien en pied de carte (« Déjà un compte ? Se connecter »).
 *
 * @param {{ question?: string, href: string, label: string }} props
 */
export function AccountLink({ question, href, label }) {
  return (
    <p>
      {question ? `${question} ` : null}
      <Link href={href} className="font-semibold text-lagoon underline-offset-4 hover:text-lagoon-deep hover:underline">
        {label}
      </Link>
    </p>
  );
}
