'use server';

import { headers } from 'next/headers';
import { refresh } from 'next/cache';
import { requireAdmin } from '@/lib/dal';
import { getSaspayClient } from '@/lib/saspay/config';
import { refreshRates, setManualRate } from '@/lib/rates/refresh';
import { parseRate } from '@/lib/rules/exchange';
import { prisma } from '@/lib/prisma';

/**
 * Relit tout de suite les taux et les réseaux SasPay (même travail que la tâche de la nuit).
 */
export async function refreshRatesAction() {
  const session = await requireAdmin();
  const client = getSaspayClient();
  if (!client) return;
  await refreshRates({ client, actorId: session.user.id, headers: await headers() });
  refresh();
}

/**
 * Taux saisi à la main : unités de la monnaie pour 1 $ (« 2268.35 »).
 *
 * @param {FormData} formData
 */
export async function setManualRateAction(formData) {
  const session = await requireAdmin();
  const code = String(formData.get('code') ?? '');
  const text = String(formData.get('rate') ?? '')
    .trim()
    .replace(/\s/g, '')
    .replace(',', '.');
  if (!/^[A-Z]{3}$/.test(code) || code === 'USD') return;
  let unitsPerUsd;
  try {
    unitsPerUsd = parseRate(text);
  } catch {
    return;
  }
  const exists = await prisma.currency.count({ where: { code } });
  if (!exists) return;
  await setManualRate({ code, unitsPerUsd, actorId: session.user.id, headers: await headers() });
  refresh();
}
