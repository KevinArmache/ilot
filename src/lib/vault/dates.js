// Dates du coffre-fort. Le joueur choisit un jour de son calendrier (celui de son pays) ;
// l'argent redevient disponible au début de ce jour, à minuit heure locale.
// Module pur : utilisable côté serveur (qui décide) et dans le formulaire (affichage).

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** @type {Map<string, Intl.DateTimeFormat>} */
const formatters = new Map();

/** @param {string} timeZone */
function partsFormatter(timeZone) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/**
 * Fuseau horaire IANA reconnu par l'environnement.
 *
 * @param {string} timeZone
 */
export function isValidTimeZone(timeZone) {
  try {
    partsFormatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

/**
 * Heure murale d'un instant dans un fuseau, sous forme de millisecondes « UTC naïves ».
 *
 * @param {Date} instant
 * @param {string} timeZone
 */
function wallClock(instant, timeZone) {
  /** @type {Record<string, number>} */
  const parts = {};
  for (const part of partsFormatter(timeZone).formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

/**
 * Jour du calendrier (AAAA-MM-JJ) d'un instant dans un fuseau.
 *
 * @param {Date} instant
 * @param {string} timeZone
 */
export function localDate(instant, timeZone) {
  return new Date(wallClock(instant, timeZone)).toISOString().slice(0, 10);
}

/**
 * Date AAAA-MM-JJ valide (le 31 février est refusé).
 *
 * @param {unknown} value
 * @returns {value is string}
 */
export function isCalendarDate(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1970 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/**
 * Ajoute des jours à une date du calendrier.
 *
 * @param {string} date AAAA-MM-JJ
 * @param {number} days
 */
export function addDays(date, days) {
  if (!isCalendarDate(date)) throw new RangeError(`invalid calendar date: ${date}`);
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Nombre de jours entre deux dates du calendrier (positif si `to` est après `from`).
 *
 * @param {string} from
 * @param {string} to
 */
export function daysBetween(from, to) {
  if (!isCalendarDate(from) || !isCalendarDate(to)) throw new RangeError('invalid calendar date');
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * Instant du début d'un jour (minuit) dans un fuseau. Si minuit n'existe pas ce jour-là
 * (passage à l'heure d'été à minuit), c'est le premier instant du jour.
 *
 * @param {string} date AAAA-MM-JJ
 * @param {string} timeZone
 * @returns {Date}
 */
export function startOfLocalDay(date, timeZone) {
  if (!isCalendarDate(date)) throw new RangeError(`invalid calendar date: ${date}`);
  const midnight = Date.parse(`${date}T00:00:00Z`);
  // Les décalages vont de UTC−12 à UTC+14 : minuit local tombe dans cet intervalle. Recherche
  // dichotomique, à la seconde, du premier instant dont le jour local est `date` ou après :
  // juste quel que soit le changement d'heure de la nuit.
  let before = midnight - 15 * 3_600_000;
  let after = midnight + 13 * 3_600_000;
  while (after - before > 1000) {
    const middle = before + Math.floor((after - before) / 2000) * 1000;
    if (localDate(new Date(middle), timeZone) < date) before = middle;
    else after = middle;
  }
  return new Date(after);
}

/**
 * @typedef {{ minDays: number, maxDays: number }} LockDateRules
 * @typedef {'invalid' | 'too_soon' | 'too_far'} LockDateProblem
 */

/**
 * Bornes du choix de date, dans le calendrier du joueur.
 *
 * @param {Date} now
 * @param {string} timeZone
 * @param {LockDateRules} rules
 */
export function lockDateRange(now, timeZone, rules) {
  const today = localDate(now, timeZone);
  return { today, min: addDays(today, rules.minDays), max: addDays(today, rules.maxDays) };
}

/**
 * Vérifie la date de fin choisie. Renvoie le problème, ou null si elle est acceptée.
 *
 * @param {unknown} date
 * @param {{ now: Date, timeZone: string, rules: LockDateRules }} context
 * @returns {LockDateProblem | null}
 */
export function checkLockDate(date, { now, timeZone, rules }) {
  if (!isCalendarDate(date)) return 'invalid';
  const { min, max } = lockDateRange(now, timeZone, rules);
  if (date < min) return 'too_soon';
  if (date > max) return 'too_far';
  return null;
}
