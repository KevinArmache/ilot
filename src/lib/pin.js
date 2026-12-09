import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

// Code PIN à 4 chiffres (module pur : le secret est passé en paramètre).
// Il confirme chaque retrait et chaque déblocage. Comme 4 chiffres ne font que 10 000
// combinaisons, le code est d'abord mêlé à un secret serveur (HMAC avec PIN_PEPPER) puis
// haché avec scrypt et un sel : une copie de la base seule ne permet pas de le retrouver.
// Les essais sont limités en base (src/lib/player-pin.js).

const scryptAsync =
  /** @type {(password: Buffer, salt: Buffer, keylen: number, options: import('node:crypto').ScryptOptions) => Promise<Buffer>} */ (
    promisify(scrypt)
  );

export const PIN_LENGTH = 4;
const PARAMS = { N: 16_384, r: 8, p: 1 };
const KEY_LENGTH = 32;

/** @typedef {'format' | 'trivial' | 'mismatch'} PinProblem */

/**
 * Codes trop faciles à deviner : quatre fois le même chiffre, ou une suite (1234, 9876…).
 *
 * @param {string} pin
 * @returns {boolean}
 */
export function isTrivialPin(pin) {
  const digits = [...pin].map(Number);
  const steps = digits.slice(1).map((digit, index) => digit - digits[index]);
  return steps.every((step) => step === 0) || steps.every((step) => step === 1) || steps.every((step) => step === -1);
}

/**
 * Vérifie un nouveau code et sa confirmation. Renvoie le problème, ou null.
 *
 * @param {string} pin
 * @param {string} [confirmation]
 * @returns {PinProblem | null}
 */
export function checkNewPin(pin, confirmation = pin) {
  if (typeof pin !== 'string' || !new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) return 'format';
  if (isTrivialPin(pin)) return 'trivial';
  if (pin !== confirmation) return 'mismatch';
  return null;
}

/**
 * @param {string} pin
 * @param {string} pepper
 * @returns {Buffer}
 */
function peppered(pin, pepper) {
  if (!pepper || pepper.length < 32) throw new Error('PIN pepper is missing or too short');
  return createHmac('sha256', pepper).update(pin).digest();
}

/**
 * @param {string} pin
 * @param {string} pepper
 * @returns {Promise<string>} `scrypt$N$r$p$sel$hash` (base64)
 */
export async function hashPin(pin, pepper) {
  const salt = randomBytes(16);
  const key = await scryptAsync(peppered(pin, pepper), salt, KEY_LENGTH, PARAMS);
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), key.toString('base64')].join('$');
}

/**
 * Comparaison en temps constant.
 *
 * @param {string} pin
 * @param {string} stored
 * @param {string} pepper
 * @returns {Promise<boolean>}
 */
export async function verifyPinHash(pin, stored, pepper) {
  const [scheme, N, r, p, salt, expected] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !expected) return false;
  const expectedKey = Buffer.from(expected, 'base64');
  const key = await scryptAsync(peppered(pin, pepper), Buffer.from(salt, 'base64'), expectedKey.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
  });
  return key.length === expectedKey.length && timingSafeEqual(key, expectedKey);
}
