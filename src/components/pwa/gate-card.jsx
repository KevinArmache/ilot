/**
 * Carte des portes d'entrée (installation, notifications), au style des écrans de compte.
 *
 * @param {{ id: string, title: string, lead?: string, children?: import('react').ReactNode }} props
 */
export function GateCard({ id, title, lead, children }) {
  return (
    <section
      aria-labelledby={id}
      className="h-fit w-full max-w-md self-start rounded-[var(--radius-card)] border border-line bg-white/90 p-6 shadow-[0_30px_60px_-40px_rgb(7_59_76/0.45)] backdrop-blur sm:p-10"
    >
      <h1 id={id} className="text-3xl font-extrabold tracking-tight text-lagoon-deep sm:text-4xl">
        {title}
      </h1>
      {lead ? <p className="mt-3 leading-relaxed text-mist">{lead}</p> : null}
      {children}
    </section>
  );
}

/**
 * Étapes numérotées.
 *
 * @param {{ title?: string, steps: import('react').ReactNode[] }} props
 */
export function GateSteps({ title, steps }) {
  return (
    <div className="mt-6">
      {title ? <h2 className="text-sm font-semibold tracking-wide text-mist uppercase">{title}</h2> : null}
      <ol className={`${title ? 'mt-3 ' : ''}space-y-3`}>
        {steps.map((step, index) => (
          <li key={index} className="flex gap-3 text-sm leading-relaxed text-ink">
            <span
              aria-hidden="true"
              className="flex size-6 shrink-0 items-center justify-center rounded-full bg-lagoon text-xs font-bold text-white"
            >
              {index + 1}
            </span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Cadre plein écran, quand la porte remplace un écran du joueur.
 *
 * @param {{ children: import('react').ReactNode }} props
 */
export function GateFrame({ children }) {
  return (
    <div className="flex min-h-dvh flex-1 justify-center bg-[radial-gradient(120%_70%_at_50%_0%,#d9f3ef_0%,#f3fbf9_60%)] px-5 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-8 sm:pt-16">
      <main className="flex w-full justify-center">{children}</main>
    </div>
  );
}
