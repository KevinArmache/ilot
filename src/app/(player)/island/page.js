import { requireProfile } from '@/lib/dal';
import { prisma } from '@/lib/prisma';
import { getBalances } from '@/lib/ledger/balances';
import { getFreeItems, getHouseLevels } from '@/lib/settings';
import { getIslandScene } from '@/lib/island/service';
import { localized } from '@/lib/shop/catalog';
import { getShop } from '@/lib/shop/service';
import { formatMoney } from '@/lib/money-format';
import { houseLevel } from '@/lib/rules/house';
import { milestoneCount, nextRecord, remainingToNext } from '@/lib/rules/milestones';
import { getActiveProvider } from '@/lib/payments/active';
import { fillTemplate } from '@/lib/email';
import { getVault } from '@/lib/vault/service';
import { settlePlayerVault } from '@/lib/vault/settle';
import { formatCalendarDate, formatInstant } from '@/lib/vault/format';
import { getRatedCurrencies } from '@/lib/rates/service';
import { convert } from '@/lib/rules/exchange';
import { profileMoneyDisplay } from '@/lib/display-money';
import { getLocale } from '@/i18n/server';
import { loadTranslations } from '@/i18n/translations';
import { intlLocales } from '@/i18n/config';
import { IslandView } from '@/views/island-view';

export async function generateMetadata() {
  const t = await loadTranslations(await getLocale());
  return { title: t.island.metaTitle, robots: { index: false, follow: false } };
}

/** Un dépôt réussi se fête s'il date de moins d'un jour (une fois par appareil). */
const PARTY_WINDOW_MS = 24 * 60 * 60 * 1000;

export default async function IslandPage() {
  const { session, profile } = await requireProfile();
  const userId = session.user.id;
  const locale = await getLocale();
  // Blocages arrivés à leur date : rendus au disponible avant l'affichage.
  await settlePlayerVault(userId);
  const [t, balances, levels, freeKinds, island, payments, vault, shop, lastDeposit, rated] = await Promise.all([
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
    getShop(userId),
    prisma.payment.findFirst({
      where: {
        userId,
        kind: 'DEPOSIT',
        status: 'SUCCEEDED',
        completedAt: { gte: new Date(Date.now() - PARTY_WINDOW_MS) },
      },
      orderBy: { completedAt: 'desc' },
      select: { id: true },
    }),
    getRatedCurrencies(),
  ]);
  const pendingEmergency = vault.active.find((lock) => lock.pending)?.pending ?? null;
  const { currency } = profile;
  // Montants dans la monnaie d'affichage du joueur, au taux du jour ; le compte garde la sienne.
  const view = profileMoneyDisplay(profile, rated, locale);
  const money = view.show;
  const account = rated.get(currency.code);
  const record = nextRecord(island?.record ?? 0n, balances.total);
  // Paliers gagnés : jamais moins que ceux comptés par la base (une baisse de la monnaie ne
  // fait pas reculer la maison).
  const earnedBig = BigInt(island?.earned.big ?? 0);
  const reachedBig = milestoneCount(record, currency.bigMilestone);
  const house = houseLevel(earnedBig > reachedBig ? earnedBig : reachedBig, levels);
  // Sous le solde : le montant exact du compte quand l'affichage est converti ; sinon l'équivalent
  // en dollars pour un compte en monnaie locale, et l'inverse.
  const other = rated.get(currency.code === 'USD' ? profile.country.currencyCode : 'USD');
  const equivalent =
    balances.total <= 0n
      ? null
      : view.converted
        ? fillTemplate(t.island.onAccount, { amount: view.exact(balances.total) })
        : account && other && other.code !== account.code
          ? fillTemplate(t.island.equivalent, {
              amount: formatMoney(convert(balances.total, account, other), other, locale),
            })
          : null;
  const extraFloors = house.extraFloors > 1_000_000n ? 1_000_000 : Number(house.extraFloors);
  const houseNames = /** @type {Record<string, string>} */ (t.island.houseLevels);
  const provider = getActiveProvider();
  const dates = new Intl.DateTimeFormat(intlLocales[locale], { dateStyle: 'medium' });
  const storedRecord = island?.record ?? 0n;

  return (
    <IslandView
      locale={locale}
      t={t}
      greeting={fillTemplate(t.island.greeting, { name: profile.legalName.split(' ')[0] })}
      balances={{
        total: money(balances.total),
        equivalent,
        available: money(balances.available),
        locked: money(balances.locked),
      }}
      record={money(record)}
      nextMilestone={fillTemplate(t.island.nextMilestone, {
        amount: money(
          remainingToNext(record, balances.total, currency.smallMilestone, BigInt(island?.earned.small ?? 0)),
        ),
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
          roaming: island?.roaming ?? [],
        },
        toPlace: island?.toPlace ?? 0,
        freeKinds,
        shopToPlace: island?.shopToPlace ?? [],
        celebrateKey: lastDeposit?.id ?? null,
      }}
      leaderboards={{ intlLocale: intlLocales[locale] }}
      shop={
        shop
          ? {
              available: fillTemplate(t.shop.available, { amount: money(shop.available) }),
              copy: {
                title: t.shop.title,
                lead: t.shop.lead,
                buy: t.shop.buy,
                full: t.shop.full,
                pin: t.shop.pin,
                pinHint: t.shop.pinHint,
                confirm: t.shop.confirm,
                pending: t.shop.pending,
                cancel: t.shop.cancel,
                close: t.shop.close,
                empty: t.shop.empty,
              },
              entries: shop.entries.map((entry) => {
                const name = localized(entry.name, locale);
                return {
                  id: entry.id,
                  kind: entry.kind,
                  placement: entry.placement,
                  name,
                  description: localized(entry.description, locale),
                  unlocked: entry.unlocked,
                  full: entry.full,
                  affordable: entry.affordable,
                  price: money(entry.price),
                  from: fillTemplate(t.shop.from, { amount: money(entry.unlockAt) }),
                  progress: entry.progress,
                  progressLabel: fillTemplate(t.shop.progress, {
                    record: money(storedRecord),
                    amount: money(entry.unlockAt),
                  }),
                  owned: entry.owned > 0 ? fillTemplate(t.shop.owned, { count: entry.owned }) : null,
                  confirmTitle: fillTemplate(t.shop.confirmTitle, { name }),
                  confirmLead: entry.affordable
                    ? fillTemplate(t.shop.confirmLead, {
                        price: view.both(entry.price),
                        rest: view.both(shop.available - entry.price),
                      })
                    : null,
                  missing: entry.affordable
                    ? null
                    : fillTemplate(t.shop.missing, { amount: money(entry.price - shop.available) }),
                  arrived: fillTemplate(t.shop.arrived, { name }),
                };
              }),
            }
          : null
      }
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
