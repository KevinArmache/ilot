-- Îlot · J7 : boutique d'objets vivants.
-- Partie 1 : généré par `prisma migrate diff` depuis le schéma J6.
-- Partie 2 : contrôles écrits à la main.
-- Partie 3 : catalogue de départ (section 5.1), modifiable dans le panel.

-- ============================================================================================
-- Partie 1 : tables
-- ============================================================================================
-- CreateEnum
CREATE TYPE "ShopPlacement" AS ENUM ('CELL', 'ROAMING');

-- AlterTable
ALTER TABLE "placedItem" ADD COLUMN     "purchaseId" TEXT;

-- CreateTable
CREATE TABLE "shopItem" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "description" JSONB NOT NULL,
    "placement" "ShopPlacement" NOT NULL DEFAULT 'CELL',
    "maxPerPlayer" INTEGER,
    "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "availableFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shopItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shopItemPrice" (
    "shopItemId" TEXT NOT NULL,
    "currencyCode" CHAR(3) NOT NULL,
    "unlockAt" BIGINT NOT NULL,
    "price" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shopItemPrice_pkey" PRIMARY KEY ("shopItemId","currencyCode")
);

-- CreateTable
CREATE TABLE "purchase" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "shopItemId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "placement" "ShopPlacement" NOT NULL,
    "currencyCode" CHAR(3) NOT NULL,
    "price" BIGINT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "journalId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_idempotencyKey_key" ON "purchase"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_journalId_key" ON "purchase"("journalId");

-- CreateIndex
CREATE INDEX "purchase_userId_createdAt_idx" ON "purchase"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "purchase_shopItemId_idx" ON "purchase"("shopItemId");

-- CreateIndex
CREATE UNIQUE INDEX "placedItem_purchaseId_key" ON "placedItem"("purchaseId");

-- AddForeignKey
ALTER TABLE "placedItem" ADD CONSTRAINT "placedItem_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "purchase"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "shopItemPrice" ADD CONSTRAINT "shopItemPrice_shopItemId_fkey" FOREIGN KEY ("shopItemId") REFERENCES "shopItem"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "shopItemPrice" ADD CONSTRAINT "shopItemPrice_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "currency"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_shopItemId_fkey" FOREIGN KEY ("shopItemId") REFERENCES "shopItem"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "ledgerJournal"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;




-- ============================================================================================
-- Partie 2 : contrôles
-- ============================================================================================

ALTER TABLE "shopItem" ADD CONSTRAINT "shopItem_kind_check" CHECK ("kind" ~ '^[a-z][a-z0-9_]{1,31}$');
ALTER TABLE "shopItem" ADD CONSTRAINT "shopItem_text_check"
    CHECK (jsonb_typeof("name") = 'object' AND jsonb_typeof("description") = 'object');
ALTER TABLE "shopItem" ADD CONSTRAINT "shopItem_maxPerPlayer_check" CHECK ("maxPerPlayer" IS NULL OR "maxPerPlayer" > 0);
ALTER TABLE "shopItem" ADD CONSTRAINT "shopItem_countries_check"
    CHECK ("countries" IS NOT NULL AND array_to_string("countries", ',') ~ '^([A-Z]{2}(,[A-Z]{2})*)?$');

ALTER TABLE "shopItemPrice" ADD CONSTRAINT "shopItemPrice_amounts_check" CHECK ("unlockAt" >= 0 AND "price" > 0);

ALTER TABLE "purchase" ADD CONSTRAINT "purchase_price_check" CHECK ("price" > 0);

-- Un achat n'entre dans la base qu'avec son écriture au ledger (le prix retiré du disponible du
-- joueur), au prix affiché, pour un objet en vente dans son pays et débloqué par son record.
-- La ligne de l'île est verrouillée : deux achats simultanés du même joueur passent l'un après
-- l'autre (limite par joueur respectée).
CREATE FUNCTION "ilot_purchase_insert_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    item "shopItem"%ROWTYPE;
    listed "shopItemPrice"%ROWTYPE;
    island_record bigint;
    island_currency char(3);
    player_country char(2);
    bought bigint;
BEGIN
    SELECT * INTO item FROM "shopItem" WHERE "id" = NEW."shopItemId";
    IF NEW."kind" <> item."kind" OR NEW."placement" <> item."placement" THEN
        RAISE EXCEPTION 'purchase: kind or placement differs from the shop item' USING ERRCODE = 'check_violation';
    END IF;
    IF item."availableFrom" > "ilot_utc_now"()
        OR (item."retiredAt" IS NOT NULL AND item."retiredAt" <= "ilot_utc_now"()) THEN
        RAISE EXCEPTION 'purchase: item is not on sale' USING ERRCODE = 'check_violation';
    END IF;

    SELECT "record", "currencyCode" INTO island_record, island_currency
    FROM "island" WHERE "userId" = NEW."userId" FOR UPDATE;
    IF island_record IS NULL OR island_currency <> NEW."currencyCode" THEN
        RAISE EXCEPTION 'purchase: no island in this currency' USING ERRCODE = 'check_violation';
    END IF;
    SELECT "countryCode" INTO player_country FROM "playerProfile" WHERE "userId" = NEW."userId";
    IF cardinality(item."countries") > 0 AND NOT (player_country = ANY (item."countries")) THEN
        RAISE EXCEPTION 'purchase: item is not sold in this country' USING ERRCODE = 'check_violation';
    END IF;

    SELECT * INTO listed FROM "shopItemPrice"
    WHERE "shopItemId" = NEW."shopItemId" AND "currencyCode" = NEW."currencyCode";
    IF NOT FOUND OR listed."price" <> NEW."price" THEN
        RAISE EXCEPTION 'purchase: price differs from the listed price' USING ERRCODE = 'check_violation';
    END IF;
    IF island_record < listed."unlockAt" THEN
        RAISE EXCEPTION 'purchase: item is still locked (record % < %)', island_record, listed."unlockAt"
            USING ERRCODE = 'check_violation';
    END IF;

    IF item."maxPerPlayer" IS NOT NULL THEN
        SELECT count(*) INTO bought FROM "purchase"
        WHERE "userId" = NEW."userId" AND "shopItemId" = NEW."shopItemId";
        IF bought + 1 > item."maxPerPlayer" THEN
            RAISE EXCEPTION 'purchase: limit per player reached' USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM "ledgerJournal" j
        JOIN "ledgerEntry" e ON e."journalId" = j."id"
        JOIN "ledgerAccount" a ON a."id" = e."accountId"
        WHERE j."id" = NEW."journalId" AND j."kind" = 'PURCHASE'
            AND a."kind" = 'USER_AVAILABLE' AND a."userId" = NEW."userId"
            AND a."currency" = NEW."currencyCode" AND e."amount" = -NEW."price"
    ) THEN
        RAISE EXCEPTION 'purchase: the ledger entry for this price is missing' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER "purchase_insert_guard" BEFORE INSERT ON "purchase"
    FOR EACH ROW EXECUTE FUNCTION "ilot_purchase_insert_guard"();

-- Un achat ne se modifie ni ne s'efface (remboursement exceptionnel : écriture inverse, J9).
CREATE TRIGGER "purchase_immutable" BEFORE UPDATE OR DELETE ON "purchase"
    FOR EACH ROW EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "purchase_no_truncate" BEFORE TRUNCATE ON "purchase"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- Éléments posés : un élément gratuit n'a pas d'achat ; un objet de la boutique se pose avec
-- son achat (même joueur, même modèle, objet à poser sur une case), une seule fois (clé unique).
CREATE OR REPLACE FUNCTION "ilot_placed_item_insert_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    earned numeric;
    placed bigint;
    bought "purchase"%ROWTYPE;
BEGIN
    IF NEW."source" = 'SHOP' THEN
        SELECT * INTO bought FROM "purchase" WHERE "id" = NEW."purchaseId";
        IF NOT FOUND OR bought."userId" <> NEW."userId" OR bought."kind" <> NEW."kind"
            OR bought."placement" <> 'CELL' THEN
            RAISE EXCEPTION 'placedItem: shop items are placed with their own purchase' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW."purchaseId" IS NOT NULL THEN
        RAISE EXCEPTION 'placedItem: milestone items have no purchase' USING ERRCODE = 'check_violation';
    END IF;
    SELECT floor(i."record"::numeric / c."smallMilestone"::numeric) INTO earned
    FROM "island" i JOIN "currency" c ON c."code" = i."currencyCode"
    WHERE i."userId" = NEW."userId"
    FOR UPDATE OF i;
    SELECT count(*) INTO placed FROM "placedItem" WHERE "userId" = NEW."userId" AND "source" = 'MILESTONE';
    IF earned IS NULL OR placed + 1 > earned THEN
        RAISE EXCEPTION 'placedItem: no milestone item left to place' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION "ilot_placed_item_update_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."id" <> OLD."id" OR NEW."userId" <> OLD."userId" OR NEW."kind" <> OLD."kind"
        OR NEW."source" <> OLD."source" OR NEW."createdAt" <> OLD."createdAt"
        OR NEW."purchaseId" IS DISTINCT FROM OLD."purchaseId" THEN
        RAISE EXCEPTION 'placedItem: only the cell and the rotation can change' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;



-- ============================================================================================
-- Partie 3 : catalogue de départ (section 5.1). Seuils et prix proches dans chaque monnaie :
-- 10 000 FC ≈ 3 000 FCFA ≈ 5 $ (les petits paliers). À confirmer par le porteur (point 7).
-- ============================================================================================

INSERT INTO "shopItem" ("id", "kind", "name", "description", "placement", "maxPerPlayer", "sortOrder", "updatedAt") VALUES
    ('shop-mango', 'mango',
     '{"fr": "Manguier", "en": "Mango tree"}',
     '{"fr": "Ses feuilles dansent au vent, ses mangues mûrissent puis tombent.", "en": "Its leaves sway in the wind, its mangoes ripen and fall."}',
     'CELL', NULL, 10, CURRENT_TIMESTAMP),
    ('shop-dog', 'dog',
     '{"fr": "Petit chien", "en": "Little dog"}',
     '{"fr": "Il se promène, court, joue, puis dort à l’ombre d’un arbre.", "en": "It wanders, runs, plays, then naps in the shade of a tree."}',
     'CELL', NULL, 20, CURRENT_TIMESTAMP),
    ('shop-fountain', 'fountain',
     '{"fr": "Fontaine", "en": "Fountain"}',
     '{"fr": "L’eau coule et éclabousse au soleil.", "en": "Water flows and splashes in the sun."}',
     'CELL', NULL, 30, CURRENT_TIMESTAMP),
    ('shop-birds', 'birds',
     '{"fr": "Oiseaux", "en": "Birds"}',
     '{"fr": "Ils volent autour de l’île et se posent sur tes arbres.", "en": "They fly around the island and land on your trees."}',
     'ROAMING', 3, 40, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'sailboat',
     '{"fr": "Voilier", "en": "Sailboat"}',
     '{"fr": "Il fait le tour de l’île en suivant la côte.", "en": "It sails around the island along the coast."}',
     'ROAMING', 3, 50, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'fireworks',
     '{"fr": "Feux d’artifice", "en": "Fireworks"}',
     '{"fr": "Ils partent le soir et à chaque palier franchi.", "en": "They go off in the evening and at every milestone."}',
     'CELL', NULL, 60, CURRENT_TIMESTAMP);

INSERT INTO "shopItemPrice" ("shopItemId", "currencyCode", "unlockAt", "price", "updatedAt") VALUES
    ('shop-mango', 'CDF', 50000, 500, CURRENT_TIMESTAMP),
    ('shop-dog', 'CDF', 100000, 1000, CURRENT_TIMESTAMP),
    ('shop-fountain', 'CDF', 200000, 1500, CURRENT_TIMESTAMP),
    ('shop-birds', 'CDF', 300000, 2000, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'CDF', 500000, 2500, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'CDF', 1000000, 5000, CURRENT_TIMESTAMP),
    ('shop-mango', 'XOF', 15000, 150, CURRENT_TIMESTAMP),
    ('shop-dog', 'XOF', 30000, 300, CURRENT_TIMESTAMP),
    ('shop-fountain', 'XOF', 60000, 450, CURRENT_TIMESTAMP),
    ('shop-birds', 'XOF', 90000, 600, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'XOF', 150000, 750, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'XOF', 300000, 1500, CURRENT_TIMESTAMP),
    ('shop-mango', 'XAF', 15000, 150, CURRENT_TIMESTAMP),
    ('shop-dog', 'XAF', 30000, 300, CURRENT_TIMESTAMP),
    ('shop-fountain', 'XAF', 60000, 450, CURRENT_TIMESTAMP),
    ('shop-birds', 'XAF', 90000, 600, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'XAF', 150000, 750, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'XAF', 300000, 1500, CURRENT_TIMESTAMP),
    ('shop-mango', 'USD', 2500, 25, CURRENT_TIMESTAMP),
    ('shop-dog', 'USD', 5000, 50, CURRENT_TIMESTAMP),
    ('shop-fountain', 'USD', 10000, 75, CURRENT_TIMESTAMP),
    ('shop-birds', 'USD', 15000, 100, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'USD', 25000, 125, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'USD', 50000, 250, CURRENT_TIMESTAMP);
