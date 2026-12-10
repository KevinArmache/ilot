import { parseRate } from '../rules/exchange.js';

// Lecture des réponses SasPay pour les taux et les réseaux (calcul pur, testé à part).
//
// Taux : GET /exchange-rates/ ne garde chaque paire que dans un sens (USD>XOF 568.08, mais
// CDF>USD 0.00044085). On prend USD>X tel quel, ou l'inverse de X>USD ; si les deux
// existent, le plus récent.
//
// Réseaux : GET /pricing/my-rates/ liste les réseaux ouverts au compte marchand, avec leurs
// frais. XC est la RDC en dollars (orange_cd_usd…). Cartes (XX), crypto (XY) et virements
// bancaires nigérians (compte virtuel) ne sont pas du mobile money : laissés de côté.

/** SasPay country code → Îlot country */
export const PROVIDER_COUNTRY_ALIASES = /** @type {Readonly<Record<string, string>>} */ ({ XC: 'CD' });
export const EXCLUDED_NETWORKS = new Set(['allbanks_ng']);

/**
 * @typedef {{ unitsPerUsd: bigint, sourceRate: string, observedAt: Date }} SourceRate
 */

/**
 * @param {unknown} value
 * @returns {Date}
 */
function dateOf(value) {
  const date = new Date(String(value ?? ''));
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

/**
 * @param {any[]} rows lignes de /exchange-rates/ (from_currency, to_currency, rate, updated_at)
 * @param {Iterable<string>} codes monnaies voulues
 * @returns {{ rates: Map<string, SourceRate>, missing: string[] }}
 */
export function ratesFromSaspay(rows, codes) {
  /** @type {Map<string, SourceRate>} */
  const rates = new Map();
  const missing = [];
  for (const code of codes) {
    if (code === 'USD') continue;
    /** @type {SourceRate | null} */
    let best = null;
    for (const row of rows) {
      const direct = row?.from_currency === 'USD' && row?.to_currency === code;
      const inverse = row?.from_currency === code && row?.to_currency === 'USD';
      if (!direct && !inverse) continue;
      let unitsPerUsd;
      try {
        unitsPerUsd = parseRate(String(row.rate), { invert: inverse });
      } catch {
        continue;
      }
      const observedAt = dateOf(row.updated_at ?? row.created_at);
      const candidate = { unitsPerUsd, sourceRate: `${row.from_currency}>${row.to_currency} ${row.rate}`, observedAt };
      if (!best || observedAt > best.observedAt || (observedAt.getTime() === best.observedAt.getTime() && direct)) {
        best = candidate;
      }
    }
    if (best) rates.set(code, best);
    else missing.push(code);
  }
  return { rates, missing };
}

/**
 * @typedef {object} NetworkRow
 * @property {string} code
 * @property {string} countryCode
 * @property {string} currencyCode
 * @property {string} providerCountry
 * @property {string} name
 * @property {boolean} payinAvailable
 * @property {boolean} payoutAvailable
 * @property {boolean} otpRequired
 * @property {string} otpInstructions
 * @property {unknown[]} payinFees
 * @property {unknown[]} payoutFees
 */

/**
 * @param {any[]} rows lignes de /pricing/my-rates/
 * @param {Map<string, string>} countryCurrencies pays d'Îlot → monnaie du pays
 * @returns {{ networks: NetworkRow[], skipped: { code: string, country: string, reason: string }[] }}
 */
export function networksFromMyRates(rows, countryCurrencies) {
  /** @type {NetworkRow[]} */
  const networks = [];
  const skipped = [];
  for (const row of rows) {
    const code = String(row?.network_code ?? '');
    const providerCountry = String(row?.country_code ?? '');
    const currencyCode = String(row?.currency ?? '');
    if (
      !/^[a-z][a-z0-9_]{1,47}$/.test(code) ||
      !/^[A-Z]{2}$/.test(providerCountry) ||
      !/^[A-Z]{3}$/.test(currencyCode)
    ) {
      skipped.push({ code: code.slice(0, 48), country: providerCountry.slice(0, 2), reason: 'invalid' });
      continue;
    }
    if (EXCLUDED_NETWORKS.has(code)) {
      skipped.push({ code, country: providerCountry, reason: 'not_mobile_money' });
      continue;
    }
    const countryCode = PROVIDER_COUNTRY_ALIASES[providerCountry] ?? providerCountry;
    const countryCurrency = countryCurrencies.get(countryCode);
    if (!countryCurrency) {
      skipped.push({ code, country: providerCountry, reason: 'unknown_country' });
      continue;
    }
    if (currencyCode !== countryCurrency && currencyCode !== 'USD') {
      skipped.push({ code, country: providerCountry, reason: 'currency' });
      continue;
    }
    networks.push({
      code,
      countryCode,
      currencyCode,
      providerCountry,
      name: String(row.network_name ?? code).slice(0, 80),
      payinAvailable: row.payin?.available === true,
      payoutAvailable: row.payout?.available === true,
      otpRequired: row.payin?.otp_required === true,
      otpInstructions: String(row.payin?.otp_instructions ?? '').slice(0, 500),
      payinFees: Array.isArray(row.payin?.tiers) ? row.payin.tiers : [],
      payoutFees: Array.isArray(row.payout?.tiers) ? row.payout.tiers : [],
    });
  }
  return { networks, skipped };
}
