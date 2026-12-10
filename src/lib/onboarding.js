import { hasLocale } from '@/i18n/config';
import { isE164 } from './phone.js';
import { checkNewPin } from './pin.js';

// Premier réglage du joueur après l'inscription (module pur) : pays, monnaie, langue,
// nom, numéro mobile money et code PIN. La base vérifie aussi pays, monnaie et indicatif.

/**
 * @typedef {{ code: string, currencyCode: string, dialCode: string, isOpen: boolean, keepsLeadingZero?: boolean }} CountryOption
 *   keepsLeadingZero : le 0 initial fait partie du numéro (Bénin, Côte d'Ivoire, Congo, Gabon)
 */
/**
 * @typedef {object} OnboardingInput
 * @property {string} countryCode
 * @property {string} currencyCode
 * @property {import('@/i18n/config').Locale} locale
 * @property {string} legalName
 * @property {string} mobileMoneyNumber au format E.164
 * @property {string} pin
 */
/** @typedef {'countryCode' | 'currencyCode' | 'locale' | 'legalName' | 'localNumber' | 'pin'} OnboardingField */
/** @typedef {'required' | 'closed' | 'currency' | 'invalid' | 'format' | 'trivial' | 'mismatch'} OnboardingProblem */

/**
 * Numéro saisi localement (« 081 234 5678 ») → E.164 (« +243812345678 »).
 * Les espaces, tirets et le 0 initial sont retirés, sauf dans les pays où ce 0 fait partie du
 * numéro (« 07 01 02 03 04 » → « +2250701020304 ») ; un numéro déjà international est accepté
 * s'il commence par l'indicatif du pays.
 *
 * @param {string} input
 * @param {string} dialCode par exemple +243
 * @param {{ keepsLeadingZero?: boolean }} [options]
 * @returns {string | null}
 */
export function toInternationalNumber(input, dialCode, { keepsLeadingZero = false } = {}) {
  const cleaned = String(input ?? '').replace(/[\s.()-]/g, '');
  if (cleaned.startsWith('+')) return cleaned.startsWith(dialCode) && isE164(cleaned) ? cleaned : null;
  const digits = cleaned.startsWith('00') ? `+${cleaned.slice(2)}` : null;
  if (digits) return toInternationalNumber(digits, dialCode);
  if (!/^\d{6,12}$/.test(cleaned)) return null;
  const international = `${dialCode}${keepsLeadingZero ? cleaned : cleaned.replace(/^0+/, '')}`;
  return isE164(international) ? international : null;
}

/**
 * Valide le formulaire de premier réglage.
 *
 * @param {Record<string, unknown>} values
 * @param {CountryOption[]} countries
 * @param {{ allowClosed?: boolean }} [options] allowClosed : un administrateur peut choisir un
 *   pays encore fermé au public, pour essayer le jeu avant l'ouverture.
 * @returns {{ ok: true, data: OnboardingInput } | { ok: false, errors: Partial<Record<OnboardingField, OnboardingProblem>> }}
 */
export function parseOnboarding(values, countries, { allowClosed = false } = {}) {
  const text = (/** @type {string} */ key) => String(values[key] ?? '').trim();
  /** @type {Partial<Record<OnboardingField, OnboardingProblem>>} */
  const errors = {};

  const country = countries.find((option) => option.code === text('countryCode'));
  if (!country) errors.countryCode = 'required';
  else if (!country.isOpen && !allowClosed) errors.countryCode = 'closed';

  const currencyCode = text('currencyCode');
  if (country && currencyCode !== country.currencyCode && currencyCode !== 'USD') errors.currencyCode = 'currency';

  const locale = text('locale');
  if (!hasLocale(locale)) errors.locale = 'required';

  const legalName = text('legalName').replace(/\s+/g, ' ');
  if (legalName.length < 2 || legalName.length > 120) errors.legalName = 'required';

  const mobileMoneyNumber = country
    ? toInternationalNumber(text('localNumber'), country.dialCode, { keepsLeadingZero: country.keepsLeadingZero })
    : null;
  if (country && !mobileMoneyNumber) errors.localNumber = 'invalid';

  const pinProblem = checkNewPin(String(values.pin ?? ''), String(values.pinConfirmation ?? ''));
  if (pinProblem) errors.pin = pinProblem;

  if (Object.keys(errors).length || !country || !mobileMoneyNumber || !hasLocale(locale)) return { ok: false, errors };
  return {
    ok: true,
    data: {
      countryCode: country.code,
      currencyCode,
      locale,
      legalName,
      mobileMoneyNumber,
      pin: String(values.pin),
    },
  };
}
