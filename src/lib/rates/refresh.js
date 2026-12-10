import 'server-only';
import { prisma } from '../prisma.js';
import { inTransaction } from '../transaction.js';
import { recordAudit } from '../audit.js';
import { getSetting } from '../settings.js';
import { rateChangeBps } from '../rules/exchange.js';
import { SaspayError } from '../saspay/client.js';
import { currencyMilestones, parseUsdAmounts, shopItemAmounts } from './derived.js';
import { getRatedCurrencies } from './service.js';
import { networksFromMyRates, ratesFromSaspay } from './saspay.js';

// Relecture quotidienne des taux SasPay (tâche /api/cron/rates, ou bouton du panel).
//
// Un nouveau taux s'ajoute à exchangeRate, puis les paliers de la monnaie et les prix de la
// boutique sont recalculés, le tout dans une seule transaction. Un écart de plus de 15 % avec
// le taux précédent est refusé (rien ne change pour cette monnaie, alerte dans le panel) :
// l'administrateur peut alors saisir le taux à la main. Les réseaux du compte marchand et leurs
// frais sont relus en même temps ; un réseau qui disparaît est marqué indisponible.

/** @typedef {import('../transaction.js').Tx} Tx */
/** @typedef {import('../transaction.js').Db} Db */
/** @typedef {import('./saspay.js').SourceRate} SourceRate */
/** @typedef {import('./saspay.js').NetworkRow} NetworkRow */
/** @typedef {import('../saspay/client.js').SaspayClient} SaspayClient */

export const MAX_DAILY_CHANGE_BPS = 1_500n;
const ACTIONS = /** @type {const} */ (['rates.refreshed', 'rates.alert', 'rates.manual']);

/**
 * Enregistre de nouveaux taux et recalcule ce qui en découle.
 *
 * @param {Tx} tx
 * @param {Map<string, SourceRate>} rates
 * @param {{ source: 'saspay' | 'manual', createdById?: string | null, maxChangeBps?: bigint | null }} options
 */
export async function applyRates(tx, rates, { source, createdById = null, maxChangeBps = MAX_DAILY_CHANGE_BPS }) {
  const [current, usdSetting, items] = await Promise.all([
    getRatedCurrencies({ db: tx }),
    getSetting('amounts.usd', { db: tx }),
    tx.shopItem.findMany({ select: { id: true, unlockAtUsd: true, priceUsd: true } }),
  ]);
  const usd = parseUsdAmounts(usdSetting);
  /** @type {{ code: string, previous: string, next: string, changeBps: number }[]} */
  const updated = [];
  /** @type {{ code: string, previous: string, next: string, changeBps: number }[]} */
  const rejected = [];
  for (const [code, rate] of rates) {
    const currency = current.get(code);
    if (!currency || code === 'USD') continue;
    if (rate.unitsPerUsd === currency.rate) continue;
    const changeBps = rateChangeBps(currency.rate, rate.unitsPerUsd);
    const change = {
      code,
      previous: currency.rate.toString(),
      next: rate.unitsPerUsd.toString(),
      changeBps: Number(changeBps),
    };
    if (maxChangeBps !== null && changeBps > maxChangeBps) {
      rejected.push(change);
      continue;
    }
    await tx.exchangeRate.create({
      data: {
        currencyCode: code,
        unitsPerUsd: rate.unitsPerUsd,
        source,
        sourceRate: rate.sourceRate.slice(0, 64),
        observedAt: rate.observedAt,
        createdById,
      },
    });
    const unit = { code, decimals: currency.decimals, rate: rate.unitsPerUsd };
    // Les îles de cette monnaie suivent (trigger) : leurs compteurs ne baissent jamais.
    await tx.currency.update({ where: { code }, data: currencyMilestones(usd, unit) });
    for (const item of items) {
      const amounts = shopItemAmounts(item, unit);
      await tx.shopItemPrice.upsert({
        where: { shopItemId_currencyCode: { shopItemId: item.id, currencyCode: code } },
        create: { shopItemId: item.id, currencyCode: code, ...amounts },
        update: amounts,
      });
    }
    updated.push(change);
  }
  return { updated, rejected };
}

/**
 * Met les réseaux à jour d'après SasPay. Un réseau absent de la liste reste en base (des
 * profils peuvent le citer) mais n'est plus proposé.
 *
 * @param {Tx} tx
 * @param {NetworkRow[]} networks
 */
export async function syncNetworks(tx, networks) {
  const known = await tx.paymentNetwork.findMany({
    select: { code: true, payinAvailable: true, payoutAvailable: true },
  });
  const listed = new Set(networks.map((network) => network.code));
  for (const network of networks) {
    const { code, payinFees, payoutFees, ...fields } = network;
    const data = {
      ...fields,
      payinFees: /** @type {import('@prisma/client').Prisma.InputJsonArray} */ (payinFees),
      payoutFees: /** @type {import('@prisma/client').Prisma.InputJsonArray} */ (payoutFees),
    };
    await tx.paymentNetwork.upsert({ where: { code }, create: { code, ...data }, update: data });
  }
  const withdrawn = known.filter(
    (network) => !listed.has(network.code) && (network.payinAvailable || network.payoutAvailable),
  );
  if (withdrawn.length) {
    await tx.paymentNetwork.updateMany({
      where: { code: { in: withdrawn.map((network) => network.code) } },
      data: { payinAvailable: false, payoutAvailable: false },
    });
  }
  // Pays ouverts qui n'ont plus aucun réseau de dépôt : à regarder.
  const stranded = await tx.country.findMany({
    where: { isOpen: true, networks: { none: { payinAvailable: true } } },
    select: { code: true },
  });
  return {
    networks: networks.length,
    withdrawn: withdrawn.map((network) => network.code),
    openWithoutNetwork: stranded.map((country) => country.code),
  };
}

/**
 * @param {SaspayClient} client
 * @returns {Promise<{ rows: any[], myRates: any[] }>}
 */
async function readSaspay(client) {
  const [fromUsd, toUsd, myRates] = await Promise.all([
    client.getAll('/exchange-rates/', { from_currency: 'USD' }),
    client.getAll('/exchange-rates/', { to_currency: 'USD' }),
    client.get('/pricing/my-rates/'),
  ]);
  if (!Array.isArray(myRates)) throw new SaspayError('unexpected SasPay pricing', { code: 'invalid_list' });
  return { rows: [...fromUsd, ...toUsd], myRates };
}

/**
 * Relit les taux et les réseaux chez SasPay et les applique.
 *
 * @param {{ client: SaspayClient, db?: Db, actorId?: string | null, headers?: Pick<Headers, 'get'> }} options
 */
export async function refreshRates({ client, db = prisma, actorId = null, headers }) {
  /** @type {{ rows: any[], myRates: any[] }} */
  let fetched;
  try {
    fetched = await readSaspay(client);
  } catch (error) {
    const reason = error instanceof SaspayError ? { status: error.status, code: error.code } : { code: 'unknown' };
    console.error(`[rates] SasPay read failed: ${JSON.stringify(reason)}`);
    await recordAudit(/** @type {Tx} */ (db), {
      actorId,
      action: 'rates.alert',
      targetType: 'exchangeRate',
      data: { ok: false, fetchFailed: reason },
      headers,
    });
    return { ok: false, fetchFailed: reason };
  }
  const { rows, myRates } = fetched;

  return inTransaction(db, async (tx) => {
    const [currencies, countries] = await Promise.all([
      tx.currency.findMany({ select: { code: true } }),
      tx.country.findMany({ select: { code: true, currencyCode: true } }),
    ]);
    const { rates, missing } = ratesFromSaspay(
      rows,
      currencies.map((currency) => currency.code),
    );
    const { networks, skipped } = networksFromMyRates(
      myRates,
      new Map(countries.map((country) => [country.code, country.currencyCode])),
    );
    const applied = await applyRates(tx, rates, { source: 'saspay', createdById: actorId });
    const synced = await syncNetworks(tx, networks);
    const report = {
      ok: applied.rejected.length === 0 && missing.length === 0 && synced.openWithoutNetwork.length === 0,
      updated: applied.updated,
      rejected: applied.rejected,
      missing,
      ...synced,
      // Cartes (XX) et crypto (XY) : toujours là, sans intérêt pour le panel.
      skipped: skipped.filter((entry) => entry.reason !== 'unknown_country' || !/^X[A-Z]$/.test(entry.country)),
    };
    await recordAudit(tx, {
      actorId,
      action: report.ok ? 'rates.refreshed' : 'rates.alert',
      targetType: 'exchangeRate',
      data: report,
      headers,
    });
    if (!report.ok) {
      console.error(
        `[rates] alert: ${JSON.stringify({ rejected: report.rejected.map((entry) => entry.code), missing, open: synced.openWithoutNetwork })}`,
      );
    }
    return report;
  });
}

/**
 * Taux saisi à la main dans le panel (après une alerte, ou si SasPay ne donne plus la
 * monnaie). Pas de limite d'écart : l'administrateur l'a vérifié.
 *
 * @param {{ code: string, unitsPerUsd: bigint, actorId: string, headers?: Pick<Headers, 'get'>, db?: Db }} input
 */
export function setManualRate({ code, unitsPerUsd, actorId, headers, db = prisma }) {
  return inTransaction(db, async (tx) => {
    const rates = new Map([
      [code, { unitsPerUsd, sourceRate: `USD>${code} ${formatRate(unitsPerUsd)}`, observedAt: new Date() }],
    ]);
    const applied = await applyRates(tx, rates, { source: 'manual', createdById: actorId, maxChangeBps: null });
    await recordAudit(tx, {
      actorId,
      action: 'rates.manual',
      targetType: 'exchangeRate',
      targetId: code,
      data: { updated: applied.updated },
      headers,
    });
    return applied;
  });
}

/**
 * Taux en millionièmes écrit en décimal (« 2268.345242 »).
 *
 * @param {bigint} unitsPerUsd
 */
export function formatRate(unitsPerUsd) {
  const whole = unitsPerUsd / 1_000_000n;
  const fraction = (unitsPerUsd % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/**
 * Dernière relecture ou saisie, pour le panel.
 *
 * @param {{ db?: Db }} [options]
 */
export function getLastRatesEvent({ db = prisma } = {}) {
  return db.auditLog.findFirst({
    where: { action: { in: [...ACTIONS] } },
    orderBy: { createdAt: 'desc' },
    select: { action: true, data: true, createdAt: true },
  });
}
