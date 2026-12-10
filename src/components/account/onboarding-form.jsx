'use client';

import { useActionState, useId, useState } from 'react';
import { completeOnboardingAction } from '@/actions/onboarding';
import { buttonClasses } from '@/components/ui/button';
import { alertClasses, fieldClasses, fieldControlClasses } from '@/components/ui/field';
import { describedBy, FormField } from '@/components/ui/form-field';

/**
 * @typedef {object} CountryChoice
 * @property {string} code
 * @property {string} name
 * @property {string} currencyCode
 * @property {string} currencyLabel
 * @property {string} dialCode
 */

/**
 * @typedef {object} OnboardingCopy
 * @property {string} country
 * @property {string} countryPlaceholder
 * @property {string} currency
 * @property {string} currencyHint
 * @property {string} language
 * @property {string} legalName
 * @property {string} legalNameHint
 * @property {string} mobileMoney
 * @property {string} mobileMoneyHint
 * @property {string} pin
 * @property {string} pinHint
 * @property {string} pinConfirmation
 * @property {string} submit
 * @property {string} pending
 */

/**
 * Premier réglage : la monnaie et l'indicatif suivent le pays choisi.
 *
 * @param {{
 *   countries: CountryChoice[],
 *   suggestedCountry?: string | null,
 *   usd: { code: string, label: string },
 *   languages: { code: string, label: string }[],
 *   locale: string,
 *   copy: OnboardingCopy,
 * }} props
 */
export function OnboardingForm({ countries, suggestedCountry = null, usd, languages, locale, copy }) {
  const [state, formAction, isPending] = useActionState(completeOnboardingAction, null);
  const [countryCode, setCountryCode] = useState(
    state?.values?.countryCode ?? (countries.length === 1 ? countries[0].code : (suggestedCountry ?? '')),
  );
  const country = countries.find((option) => option.code === countryCode);
  const [currencyCode, setCurrencyCode] = useState(state?.values?.currencyCode ?? country?.currencyCode ?? '');
  const id = useId();
  const errors = state?.fieldErrors ?? {};
  const inputId = (/** @type {string} */ name) => `${id}-${name}`;
  /**
   * Attributs d'accessibilité d'un contrôle (aide, erreur, état invalide).
   *
   * @param {import('@/lib/onboarding').OnboardingField} name
   * @param {string} [hint]
   */
  const a11y = (name, hint) => ({
    id: inputId(name),
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': describedBy(inputId(name), { hint, error: errors[name] }),
  });

  const currencies = country ? [{ code: country.currencyCode, label: country.currencyLabel }, usd] : [];

  return (
    <form action={formAction} className="space-y-6" noValidate>
      {state?.error ? (
        <p role="alert" className={alertClasses}>
          {state.error}
        </p>
      ) : null}

      <div className="grid gap-6 sm:grid-cols-2">
        <FormField inputId={inputId('countryCode')} label={copy.country} error={errors.countryCode}>
          <select
            name="countryCode"
            required
            value={countryCode}
            onChange={(event) => {
              const next = countries.find((option) => option.code === event.target.value);
              setCountryCode(event.target.value);
              setCurrencyCode(next?.currencyCode ?? '');
            }}
            {...a11y('countryCode')}
            className={fieldClasses}
          >
            <option value="" disabled>
              {copy.countryPlaceholder}
            </option>
            {countries.map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </select>
        </FormField>

        <FormField inputId={inputId('locale')} label={copy.language} error={errors.locale}>
          <select
            name="locale"
            required
            defaultValue={state?.values?.locale ?? locale}
            {...a11y('locale')}
            className={fieldClasses}
          >
            {languages.map((language) => (
              <option key={language.code} value={language.code} lang={language.code}>
                {language.label}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <FormField
        inputId={inputId('currencyCode')}
        label={copy.currency}
        hint={copy.currencyHint}
        error={errors.currencyCode}
      >
        <select
          name="currencyCode"
          required
          disabled={!country}
          value={currencyCode}
          onChange={(event) => setCurrencyCode(event.target.value)}
          {...a11y('currencyCode', copy.currencyHint)}
          className={fieldClasses}
        >
          {currencies.map((currency) => (
            <option key={currency.code} value={currency.code}>
              {currency.label}
            </option>
          ))}
        </select>
      </FormField>

      <FormField
        inputId={inputId('legalName')}
        label={copy.legalName}
        hint={copy.legalNameHint}
        error={errors.legalName}
      >
        <input
          name="legalName"
          type="text"
          autoComplete="name"
          required
          minLength={2}
          maxLength={120}
          defaultValue={state?.values?.legalName}
          {...a11y('legalName', copy.legalNameHint)}
          className={fieldClasses}
        />
      </FormField>

      <FormField
        inputId={inputId('localNumber')}
        label={copy.mobileMoney}
        hint={copy.mobileMoneyHint}
        error={errors.localNumber}
      >
        <div className="mt-2 flex">
          <span
            className="inline-flex h-12 shrink-0 items-center rounded-l-[var(--radius-field)] border border-r-0 border-line bg-foam px-3 text-base text-mist"
            aria-hidden="true"
          >
            {country?.dialCode ?? '+'}
          </span>
          <input
            name="localNumber"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            required
            maxLength={20}
            defaultValue={state?.values?.localNumber}
            {...a11y('localNumber', copy.mobileMoneyHint)}
            className={`${fieldControlClasses} min-w-0 rounded-r-[var(--radius-field)]`}
          />
        </div>
      </FormField>

      <div className="grid gap-6 sm:grid-cols-2">
        <FormField inputId={inputId('pin')} label={copy.pin} hint={copy.pinHint} error={errors.pin}>
          <input
            name="pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]{4}"
            minLength={4}
            maxLength={4}
            required
            {...a11y('pin', copy.pinHint)}
            className={`${fieldClasses} tracking-[0.5em]`}
          />
        </FormField>
        <FormField inputId={inputId('pinConfirmation')} label={copy.pinConfirmation}>
          <input
            id={inputId('pinConfirmation')}
            name="pinConfirmation"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]{4}"
            minLength={4}
            maxLength={4}
            required
            className={`${fieldClasses} tracking-[0.5em]`}
          />
        </FormField>
      </div>

      <button type="submit" disabled={isPending} className={buttonClasses({ className: 'w-full sm:w-auto' })}>
        {isPending ? copy.pending : copy.submit}
      </button>
    </form>
  );
}
