import Link from 'next/link';

/**
 * Carte d'un écran du joueur (paiements, coffre-fort, aide) : lien de retour, titre,
 * introduction, contenu.
 *
 * @param {{
 *   title: string,
 *   lead?: string,
 *   backLabel: string,
 *   backHref?: string,
 *   testMode?: string | null,
 *   children?: import('react').ReactNode,
 * }} props
 */
export function PaymentScreen({ title, lead, backLabel, backHref = '/island', testMode, children }) {
  return (
    <div>
      <Link
        href={backHref}
        className="text-sm font-semibold text-lagoon underline-offset-4 hover:text-lagoon-deep hover:underline"
      >
        ← {backLabel}
      </Link>
      <div className="mt-4 rounded-[var(--radius-card)] border border-line bg-white/90 p-6 shadow-[0_30px_60px_-40px_rgb(7_59_76/0.45)] backdrop-blur sm:p-8">
        {testMode ? (
          <p className="mb-6 rounded-[var(--radius-field)] border border-sand-deep bg-sand/60 px-4 py-3 text-sm font-medium text-ink">
            {testMode}
          </p>
        ) : null}
        <h1 className="text-3xl font-extrabold tracking-tight text-lagoon-deep">{title}</h1>
        {lead ? <p className="mt-3 leading-relaxed text-mist">{lead}</p> : null}
        <div className="mt-8">{children}</div>
      </div>
    </div>
  );
}
