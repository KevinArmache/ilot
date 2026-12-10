import { requireProfile } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { getBalances } from '@/lib/ledger/balances';
import { getFreeItems, getHouseLevels } from '@/lib/settings';
import { getIslandScene } from '@/lib/island/service';
import { formatMoney } from '@/lib/money-format';
import { houseLevel } from '@/lib/rules/house';
import { milestoneCount, nextRecord, remainingToNext } from '@/lib/rules/milestones';
import { getActiveProvider } from '@/lib/payments/active';
import { fillTemplate } from '@/lib/email';
import { getVault } from '@/lib/vault/service';
import { settlePlayerVault } from '@/lib/vault/settle';
import { formatCalendarDate, formatInstant } from '@/lib/vault/format';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { intlLocales } from '@/i18n/config';
import { IslandView } from '@/views/island-view';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.island.metaTitle, robots: { index: false, follow: false } };
}

export default async function IslandPage() {
  const { session, profile } = await requireProfile();
  const userId = session.user.id;
  const locale = await getLocale();
  // Blocages arrivés à leur date : rendus au disponible avant l'affichage.
  await settlePlayerVault(userId);
  const [t, balances, levels, freeKinds, island, payments, vault] = await Promise.all([
    loadTranslations(locale),
    getBalances(prisma, userId, profile.currencyCode),
    getHouseLevels(),
    getFreeItems(),
    getIslandScene(userId),
    prisma.payment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, kind: true, status: true, ledgerAmount: true, createdAt: true },
    }),
    getVault(userId, { historyLimit: 0 }),
  ]);
  const pendingEmergency = vault.active.find((lock) => lock.pending)?.pending ?? null;
  const { currency } = profile;
  const money = (/** @type {bigint} */ amount) => formatMoney(amount, currency, locale);
  const record = nextRecord(island?.record ?? 0n, balances.total);
  const house = houseLevel(milestoneCount(record, currency.bigMilestone), levels);
  const extraFloors = house.extraFloors > 1_000_000n ? 1_000_000 : Number(house.extraFloors);
  const houseNames = /** @type {Record<string, string>} */ (t.island.houseLevels);
  const provider = getActiveProvider();
  const dates = new Intl.DateTimeFormat(intlLocales[locale], { dateStyle: 'medium' });

  return (
    <IslandView
      locale={locale}
      t={t}
      greeting={fillTemplate(t.island.greeting, { name: profile.legalName.split(' ')[0] })}
      balances={{ total: money(balances.total), available: money(balances.available), locked: money(balances.locked) }}
      record={money(record)}
      nextMilestone={fillTemplate(t.island.nextMilestone, {
        amount: money(remainingToNext(record, balances.total, currency.smallMilestone)),
      })}
      house={{
        name: houseNames[house.level] ?? house.level,
        extraFloors:
          house.extraFloors > 0n ? fillTemplate(t.island.extraFloors, { count: house.extraFloors.toString() }) : null,
      }}
      vault={{
        locked: vault.locked > 0n ? money(vault.locked) : null,
        detail: vault.next
          ? fillTemplate(t.island.vault.next, { date: formatCalendarDate(vault.next.unlockDate, locale) })
          : t.island.vault.empty,
        emergency: pendingEmergency
          ? fillTemplate(t.island.vault.emergency, {
              date: formatInstant(pendingEmergency.executeAt, locale, profile.country.timeZone),
            })
          : null,
      }}
      paymentsOpen={Boolean(provider)}
      testMode={provider?.isTest ? t.payments.testMode : null}
      scene={{
        island: {
          seed: island?.seed ?? 0,
          bigCount: island?.bigCount ?? 0,
          house: { level: house.level, extraFloors },
          hasVault: vault.locked > 0n,
          items: island?.items ?? [],
        },
        toPlace: island?.toPlace ?? 0,
        freeKinds,
      }}
      payments={payments.map((payment) => ({
        id: payment.id,
        label: payment.kind === 'DEPOSIT' ? t.island.history.deposit : t.island.history.withdrawal,
        amount: `${payment.kind === 'DEPOSIT' ? '+' : '−'}${money(payment.ledgerAmount)}`,
        status: /** @type {Record<string, string>} */ (t.island.history.status)[payment.status],
        date: dates.format(payment.createdAt),
        dateTime: payment.createdAt.toISOString(),
      }))}
    />
  );
}
