import 'server-only';
import { prisma } from '../prisma.js';
import { recordAudit } from '../audit.js';
import { verifyLedger } from '../ledger/balances.js';
import { refreshStalePayments } from './service.js';

// Rapprochement quotidien (section 4.2) : ferme les paiements en attente trop anciens, vérifie
// que le ledger est juste (chaque solde = somme de ses lignes, chaque monnaie à zéro) et compte
// les paiements à vérifier, ainsi que les blocages du coffre-fort échus mais pas encore traités
// (tâche de la nuit en panne). Le résultat est inscrit au journal d'audit ; le panel l'affiche.
// La comparaison avec le relevé du partenaire agréé viendra avec son API (points ouverts 1 et 2).

/**
 * @param {{ provider: import('./provider.js').PaymentProvider | null, db?: import('./service.js').Db, now?: Date }} options
 */
export async function runReconciliation({ provider, db = prisma, now = new Date() }) {
  const refreshed = provider ? await refreshStalePayments({ provider, db, now }) : null;
  const ledger = await verifyLedger(db);
  const needsReview = await db.payment.count({ where: { needsReview: true } });
  // Deux heures de marge : la tâche du coffre-fort passe chaque nuit à 0 h 05 UTC.
  const overdue = new Date(now.getTime() - 2 * 3_600_000);
  const [overdueLocks, overdueEmergencies] = await Promise.all([
    db.vaultLock.count({ where: { status: 'ACTIVE', unlockAt: { lt: overdue } } }),
    db.emergencyUnlockRequest.count({ where: { status: 'PENDING', executeAt: { lt: overdue } } }),
  ]);
  const report = {
    ok: ledger.ok && needsReview === 0 && overdueLocks === 0 && overdueEmergencies === 0,
    ledgerOk: ledger.ok,
    drift: ledger.drift,
    unbalanced: ledger.unbalanced,
    needsReview,
    overdueLocks,
    overdueEmergencies,
    refreshed,
    ranAt: now.toISOString(),
  };
  await recordAudit(/** @type {import('@prisma/client').Prisma.TransactionClient} */ (db), {
    action: report.ok ? 'reconciliation.ok' : 'reconciliation.alert',
    targetType: 'ledger',
    data: report,
  });
  if (!report.ok)
    console.error(
      `[reconciliation] alert: ${JSON.stringify({ ledgerOk: ledger.ok, needsReview, overdueLocks, overdueEmergencies })}`,
    );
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
