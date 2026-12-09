import { requireProfile } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { getBalances } from '@/lib/ledger/balances';
import { getHouseLevels } from '@/lib/settings';
import { formatMoney } from '@/lib/money-format';
import { houseLevel } from '@/lib/rules/house';
import { milestoneCount, remainingToNext } from '@/lib/rules/milestones';
import { fillTemplate } from '@/lib/email';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { IslandView } from '@/views/island-view';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.island.metaTitle, robots: { index: false, follow: false } };
}

export default async function IslandPage() {
  const { session, profile } = await requireProfile();
  const locale = await getLocale();
  const [t, balances, levels] = await Promise.all([
    loadTranslations(locale),
    getBalances(prisma, session.user.id, profile.currencyCode),
    getHouseLevels(),
  ]);
  const { currency } = profile;
  const money = (/** @type {bigint} */ amount) => formatMoney(amount, currency, locale);

  // Le record sera enregistré avec l'île (J3). D'ici là, aucun dépôt n'est possible :
  // le record est égal au solde total.
  const record = balances.total;
  const house = houseLevel(milestoneCount(record, currency.bigMilestone), levels);
  const houseNames = /** @type {Record<string, string>} */ (t.island.houseLevels);

  return (
    <IslandView
      locale={locale}
      t={t}
      greeting={fillTemplate(t.island.greeting, { name: profile.legalName.split(' ')[0] })}
      balances={{ total: money(balances.total), available: money(balances.available), locked: money(balances.locked) }}
      nextMilestone={fillTemplate(t.island.nextMilestone, {
        amount: money(remainingToNext(record, balances.total, currency.smallMilestone)),
      })}
      house={{
        name: houseNames[house.level] ?? house.level,
        extraFloors:
          house.extraFloors > 0n ? fillTemplate(t.island.extraFloors, { count: house.extraFloors.toString() }) : null,
      }}
    />
  );
}
