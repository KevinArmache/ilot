// Historique des paiements du joueur (module pur) : filtres de la page /payments, numéro de page
// et regroupement par mois.

export const HISTORY_PAGE_SIZE = 20;
const MAX_PAGE = 500;

/** @typedef {'all' | 'deposits' | 'withdrawals'} HistoryFilter */

/** @type {readonly HistoryFilter[]} */
export const HISTORY_FILTERS = ['all', 'deposits', 'withdrawals'];

/**
 * @param {unknown} value
 * @returns {HistoryFilter}
 */
export function parseHistoryFilter(value) {
  return HISTORY_FILTERS.find((filter) => filter === value) ?? 'all';
}

/**
 * Page demandée dans l'adresse, 1 si elle est absente ou fantaisiste.
 *
 * @param {unknown} value
 * @returns {number}
 */
export function parseHistoryPage(value) {
  const page = typeof value === 'string' && /^[0-9]{1,3}$/.test(value) ? Number(value) : 1;
  return page >= 1 && page <= MAX_PAGE ? page : 1;
}

/**
 * @param {HistoryFilter} filter
 * @returns {'DEPOSIT' | 'WITHDRAWAL' | undefined}
 */
export function kindOfFilter(filter) {
  if (filter === 'deposits') return 'DEPOSIT';
  if (filter === 'withdrawals') return 'WITHDRAWAL';
  return undefined;
}

/**
 * Adresse d'une page de l'historique (paramètres par défaut omis).
 *
 * @param {{ filter: HistoryFilter, page?: number }} options
 * @returns {string}
 */
export function historyHref({ filter, page = 1 }) {
  const params = new URLSearchParams();
  if (filter !== 'all') params.set('filter', filter);
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return query ? `/payments?${query}` : '/payments';
}

/**
 * Regroupe par mois, dans le fuseau du joueur, des lignes triées de la plus récente à la plus
 * ancienne.
 *
 * @template {{ createdAt: Date }} T
 * @param {T[]} rows
 * @param {{ locale: string, timeZone: string }} options locale Intl (fr-FR, en-US…)
 * @returns {{ key: string, label: string, items: T[] }[]}
 */
export function groupByMonth(rows, { locale, timeZone }) {
  const keyFormat = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone });
  const labelFormat = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone });
  /** @type {{ key: string, label: string, items: T[] }[]} */
  const groups = [];
  for (const row of rows) {
    const key = keyFormat.format(row.createdAt);
    let group = groups.at(-1);
    if (group?.key !== key) {
      const label = labelFormat.format(row.createdAt);
      group = { key, label: label.charAt(0).toLocaleUpperCase(locale) + label.slice(1), items: [] };
      groups.push(group);
    }
    group.items.push(row);
  }
  return groups;
}
