import { IslandMark } from '@/components/site/island-mark';
import { LanguageSwitcher } from '@/components/site/language-switcher';
import { Button } from '@/components/ui/button';
import { SITE_NAME } from '@/lib/site';

/**
 * Page d'accueil provisoire (J0). L'îlot en 3D et les portes d'installation
 * remplaceront cet écran en J5 et J6.
 *
 * @param {{
 *   locale: import('@/i18n/config').Locale,
 *   t: import('@/i18n/translations').Translations,
 * }} props
 */
export function HomeView({ locale, t }) {
  const { home } = t;
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[radial-gradient(120%_80%_at_50%_0%,#d9f3ef_0%,#f3fbf9_55%,#f6e7c8_100%)]">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8">
        <p className="flex items-center gap-2 text-xl font-bold tracking-tight text-lagoon-deep">
          <IslandMark className="size-9" />
          {SITE_NAME}
        </p>
        <div className="flex items-center gap-2 sm:gap-4">
          <LanguageSwitcher locale={locale} label={t.locale.label} />
          <Button href="/sign-in" variant="secondary" size="sm">
            {home.signIn}
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pb-16 sm:px-8">
        <section className="grid flex-1 items-center gap-10 py-12 md:grid-cols-[1.1fr_0.9fr] md:py-20">
          <div>
            <p className="inline-flex rounded-full bg-lagoon/10 px-3 py-1 text-xs font-semibold tracking-wide text-lagoon uppercase">
              {home.badge}
            </p>
            <h1 className="mt-5 text-4xl leading-[1.05] font-extrabold tracking-tight text-lagoon-deep sm:text-5xl lg:text-6xl">
              {home.title}
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-mist">{home.lead}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button href="/sign-up" size="lg">
                {home.signUp}
              </Button>
            </div>
          </div>
          <div className="mx-auto w-full max-w-xs sm:max-w-sm md:max-w-none" aria-hidden="true">
            <IslandMark className="h-auto w-full drop-shadow-[0_30px_40px_rgb(7_59_76/0.25)]" />
          </div>
        </section>

        <section aria-labelledby="steps-title" className="py-8">
          <h2 id="steps-title" className="text-2xl font-bold tracking-tight text-lagoon-deep sm:text-3xl">
            {home.stepsTitle}
          </h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-3">
            {home.steps.map((step, index) => (
              <li
                key={step.title}
                className="rounded-[var(--radius-card)] border border-line bg-white/80 p-6 backdrop-blur"
              >
                <span className="flex size-9 items-center justify-center rounded-full bg-coral text-sm font-bold text-white">
                  {index + 1}
                </span>
                <h3 className="mt-4 text-lg font-semibold text-ink">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-mist">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="rules-title" className="py-8">
          <h2 id="rules-title" className="text-2xl font-bold tracking-tight text-lagoon-deep sm:text-3xl">
            {home.rulesTitle}
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {home.rules.map((rule) => (
              <li
                key={rule}
                className="flex items-start gap-3 rounded-[var(--radius-field)] bg-lagoon-deep px-5 py-4 text-white"
              >
                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-sand" aria-hidden="true" />
                <span className="leading-relaxed">{rule}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="border-t border-line/80 px-5 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center text-sm text-mist">
        © {SITE_NAME}
      </footer>
    </div>
  );
}
