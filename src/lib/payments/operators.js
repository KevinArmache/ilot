// Opérateur mobile money d'un numéro, d'après son préfixe (module pur, aussi utilisé par le
// navigateur). SasPay exige l'opérateur à chaque paiement et ne le déduit pas du numéro : un
// numéro Vodacom envoyé à Afrimoney est refusé (no_route_available). Le formulaire choisit donc
// l'opérateur du numéro et prévient si le joueur en prend un autre.
// Préfixes connus par pays (2 premiers chiffres après l'indicatif). Un pays absent ou un préfixe
// inconnu ne change rien : le joueur choisit lui-même.

/** @type {Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>} */
const PREFIXES = {
  CD: {
    vodacom: ['81', '82', '83'],
    airtel: ['97', '98', '99'],
    orange: ['80', '84', '85', '89'],
    afrimoney: ['90', '91'],
  },
};

/**
 * Famille d'un code réseau SasPay : « vodacom » pour vodacom_cd et vodacom_cd_usd.
 *
 * @param {string} code
 * @returns {string}
 */
export function networkFamily(code) {
  return code.split('_')[0];
}

/**
 * Opérateur d'un numéro au format E.164, ou null s'il est inconnu.
 *
 * @param {string} number par exemple +243812345678
 * @param {{ code: string, dialCode: string }} country
 * @returns {string | null}
 */
export function operatorOfNumber(number, country) {
  const table = PREFIXES[country.code];
  if (!table || !number.startsWith(country.dialCode)) return null;
  const prefix = number.slice(country.dialCode.length, country.dialCode.length + 2);
  for (const [family, prefixes] of Object.entries(table)) if (prefixes.includes(prefix)) return family;
  return null;
}

/**
 * Opérateur proposé dans le formulaire : celui du numéro (dans la monnaie du compte si
 * possible), sinon le dernier utilisé, sinon le premier de la liste.
 *
 * @template {{ code: string, currencyCode: string }} N
 * @param {N[]} networks
 * @param {{ operator: string | null, remembered: string | null, accountCurrency: string }} input
 * @returns {N | null}
 */
export function proposedNetwork(networks, { operator, remembered, accountCurrency }) {
  const last = networks.find((network) => network.code === remembered) ?? null;
  const matching = operator ? networks.filter((network) => networkFamily(network.code) === operator) : [];
  if (!matching.length) return last ?? networks[0] ?? null;
  if (last && matching.includes(last)) return last;
  return matching.find((network) => network.currencyCode === accountCurrency) ?? matching[0];
}
