'use server';

import { headers } from 'next/headers';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { recordAudit } from '@/lib/audit';

/**
 * Ouvre ou ferme un pays aux inscriptions. Un pays ne s'ouvre qu'avec un partenaire agréé
 * et un avis juridique local (D8), et la base refuse un pays sans opérateur de dépôt SasPay.
 * Chaque changement est inscrit au journal d'audit.
 *
 * @param {FormData} formData
 */
export async function setCountryOpenAction(formData) {
  const session = await requireAdmin();
  const code = String(formData.get('code') ?? '');
  const open = formData.get('open') === 'true';
  if (!/^[A-Z]{2}$/.test(code)) return;

  const requestHeaders = await headers();
  try {
    await prisma.$transaction(async (tx) => {
      // Ne change que si l'état diffère : un double clic n'écrit qu'une ligne d'audit.
      const { count } = await tx.country.updateMany({ where: { code, isOpen: !open }, data: { isOpen: open } });
      if (count === 0) return;
      await recordAudit(tx, {
        actorId: session.user.id,
        action: open ? 'country.opened' : 'country.closed',
        targetType: 'country',
        targetId: code,
        headers: requestHeaders,
      });
    });
  } catch (error) {
    if (open && error instanceof Error && error.message.includes('has no payment network')) {
      redirect(`/admin/countries?refused=${code}`);
    }
    throw error;
  }
  refresh();
}
