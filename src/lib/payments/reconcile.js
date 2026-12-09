import 'server-only';
import { prisma } from '../prisma.js';
import { recordAudit } from '../audit.js';
import { verifyLedger } from '../ledger/balances.js';
import { refreshStalePayments } from './service.js';

// Rapprochement quotidien (section 4.2) : ferme les paiements en attente trop anciens, vérifie
// que le ledger est juste (chaque solde = somme de ses lignes, chaque monnaie à zéro) et compte
// les paiements à vérifier. Le résultat est inscrit au journal d'audit ; le panel l'affiche.
// La comparaison avec le relevé du partenaire agréé viendra avec son API (points ouverts 1 et 2).

/**
 * @param {{ provider: import('./provider.js').PaymentProvider | null, db?: import('./service.js').Db, now?: Date }} options
 */
export async function runReconciliation({ provider, db = prisma, now = new Date() }) {
  const refreshed = provider ? await refreshStalePayments({ provider, db, now }) : null;
  const ledger = await verifyLedger(db);
  const needsReview = await db.payment.count({ where: { needsReview: true } });
  const report = {
    ok: ledger.ok && needsReview === 0,
    ledgerOk: ledger.ok,
    drift: ledger.drift,
    unbalanced: ledger.unbalanced,
    needsReview,
    refreshed,
    ranAt: now.toISOString(),
  };
  await recordAudit(/** @type {import('@prisma/client').Prisma.TransactionClient} */ (db), {
    action: report.ok ? 'reconciliation.ok' : 'reconciliation.alert',
    targetType: 'ledger',
    data: report,
  });
  if (!report.ok) console.error(`[reconciliation] alert: ${JSON.stringify({ ledgerOk: ledger.ok, needsReview })}`);
  return report;
}

/**
 * Dernier rapprochement, pour le panel.
 *
 * @param {{ db?: import('./service.js').Db }} [options]
 */
export function getLastReconciliation({ db = prisma } = {}) {
  return db.auditLog.findFirst({
    where: { action: { in: ['reconciliation.ok', 'reconciliation.alert'] } },
    orderBy: { createdAt: 'desc' },
    select: { action: true, data: true, createdAt: true },
  });
}
