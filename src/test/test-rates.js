import { currencyMilestones, parseUsdAmounts, shopItemAmounts } from '../lib/rates/derived.js';

// Taux ronds pour les bases de test (`pnpm test:db` et parcours e2e) : 2 000 FC et 600 FCFA
// pour 1 $. Les montants des tests restent lisibles (petit palier 10 000 FC = 5 $) et ne
// bougent pas quand le marché ou les taux de la migration changent. Les paliers et les prix
// sont recalculés comme le fait la relecture quotidienne (rates/derived.js).

export const TEST_RATES = /** @type {const} */ ({
  CDF: 2_000_000_000n,
  XOF: 600_000_000n,
  XAF: 600_000_000n,
});

/**
 * @param {{ query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }} db PGlite
 */
export async function pinTestRates(db) {
  const setting = await db.query(
    `SELECT "value" FROM "setting" WHERE "key" = 'amounts.usd' ORDER BY "validFrom" DESC, "id" DESC LIMIT 1`,
  );
  const usd = parseUsdAmounts(setting.rows[0]?.value);
  const items = (await db.query(`SELECT "id", "unlockAtUsd", "priceUsd" FROM "shopItem"`)).rows;
  for (const [code, rate] of Object.entries(TEST_RATES)) {
    const { decimals } = (await db.query(`SELECT "decimals" FROM "currency" WHERE "code" = $1`, [code])).rows[0];
    const currency = { code, decimals, rate };
    await db.query(
      `INSERT INTO "exchangeRate" ("currencyCode", "unitsPerUsd", "source", "sourceRate", "observedAt")
       VALUES ($1, $2, 'manual', $3, now())`,
      [code, rate.toString(), `USD>${code} ${rate / 1_000_000n} (test)`],
    );
    const milestones = currencyMilestones(usd, currency);
    await db.query(
      `UPDATE "currency" SET "smallMilestone" = $2, "bigMilestone" = $3, "updatedAt" = now() WHERE "code" = $1`,
      [code, milestones.smallMilestone.toString(), milestones.bigMilestone.toString()],
    );
    for (const item of items) {
      const amounts = shopItemAmounts(
        { unlockAtUsd: BigInt(item.unlockAtUsd), priceUsd: BigInt(item.priceUsd) },
        currency,
      );
      await db.query(
        `UPDATE "shopItemPrice" SET "unlockAt" = $3, "price" = $4, "updatedAt" = now()
         WHERE "shopItemId" = $1 AND "currencyCode" = $2`,
        [item.id, code, amounts.unlockAt.toString(), amounts.price.toString()],
      );
    }
  }
}
