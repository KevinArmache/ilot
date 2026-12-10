// Pseudonyme des classements (module pur, D14) : jamais le nom réel ni le numéro de téléphone.
// Mêmes règles que la base (contrainte playerProfile_pseudonym_check et ilot_pseudonym_key).

const ACCENTED = 'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖòóôõöÙÚÛÜùúûüÝýÿ';
const PLAIN = 'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOoooooUUUUuuuuYyy';
const PATTERN = new RegExp(`^[A-Za-z0-9_${ACCENTED}-]{3,24}$`);

// Animaux et choses de l'île, couleurs et pierres : « DauphinAzur-42 ».
const NOUNS = [
  'Dauphin',
  'Toucan',
  'Colibri',
  'Baobab',
  'Palmier',
  'Lagon',
  'Manguier',
  'Flamant',
  'Pélican',
  'Tortue',
  'Gazelle',
  'Lion',
  'Zèbre',
  'Girafe',
  'Hibou',
  'Perroquet',
  'Iguane',
  'Okapi',
  'Bonobo',
  'Panthère',
  'Antilope',
  'Calao',
  'Ibis',
  'Cigogne',
];
const COLORS = [
  'Azur',
  'Jade',
  'Ambre',
  'Indigo',
  'Ivoire',
  'Corail',
  'Or',
  'Argent',
  'Cuivre',
  'Ébène',
  'Saphir',
  'Rubis',
  'Émeraude',
  'Opale',
  'Perle',
  'Soleil',
  'Lune',
  'Étoile',
];

/**
 * Clé d'unicité : minuscules sans accents (« Zèbre-Or » → « zebre-or »).
 *
 * @param {string} pseudonym
 */
export function pseudonymKey(pseudonym) {
  let plain = '';
  for (const char of pseudonym) {
    const index = ACCENTED.indexOf(char);
    plain += index === -1 ? char : PLAIN[index];
  }
  return plain.toLowerCase();
}

/**
 * @typedef {'length' | 'characters' | 'digits' | 'blocked'} PseudonymProblem
 */

/**
 * Pseudonyme choisi par le joueur : 3 à 24 lettres, chiffres, tirets ou soulignements, jamais
 * 5 chiffres de suite (un numéro de téléphone ne passe pas), aucun mot refusé.
 *
 * @param {string} input
 * @param {readonly string[]} blockedWords en minuscules, sans accents
 * @returns {{ ok: true, pseudonym: string, key: string } | { ok: false, problem: PseudonymProblem }}
 */
export function checkPseudonym(input, blockedWords) {
  const pseudonym = String(input ?? '')
    .normalize('NFC')
    .trim();
  const length = [...pseudonym].length;
  if (length < 3 || length > 24) return { ok: false, problem: 'length' };
  if (!PATTERN.test(pseudonym)) return { ok: false, problem: 'characters' };
  if (/[0-9]{5}/.test(pseudonym)) return { ok: false, problem: 'digits' };
  const key = pseudonymKey(pseudonym);
  const compact = key.replace(/[_-]/g, '');
  if (blockedWords.some((word) => word && compact.includes(word.replace(/[_-]/g, '')))) {
    return { ok: false, problem: 'blocked' };
  }
  return { ok: true, pseudonym, key };
}

/**
 * Pseudonyme tiré au hasard au premier réglage (« DauphinAzur-42 »).
 *
 * @param {() => number} [random] nombre dans [0, 1)
 */
export function generatePseudonym(random = Math.random) {
  const pick = (/** @type {string[]} */ list) => list[Math.floor(random() * list.length)];
  const number = 10 + Math.floor(random() * 9990);
  return `${pick(NOUNS)}${pick(COLORS)}-${number}`;
}
