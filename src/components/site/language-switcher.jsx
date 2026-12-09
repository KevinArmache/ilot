import { setLocaleAction } from '@/actions/locale';
import { localeNames, locales } from '@/i18n/config';

/**
 * Sélecteur de langue (fonctionne sans JavaScript : simple formulaire).
 *
 * @param {{ locale: import('@/i18n/config').Locale, label: string }} props
 */
export function LanguageSwitcher({ locale, label }) {
  return (
    <form
      action={setLocaleAction}
      aria-label={label}
      className="flex items-center gap-1 rounded-full bg-white/70 p-1 backdrop-blur"
    >
      {locales.map((code) => {
        const current = code === locale;
        return (
          <button
            key={code}
            type="submit"
            name="locale"
            value={code}
            lang={code}
            aria-pressed={current}
            title={localeNames[code]}
            className={`h-8 rounded-full px-3 text-xs font-semibold uppercase transition-colors ${
              current ? 'bg-lagoon text-white' : 'text-mist hover:text-ink'
            }`}
          >
            {code}
          </button>
        );
      })}
    </form>
  );
}
