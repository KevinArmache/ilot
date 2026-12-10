-- Monnaies à valeur égale (référence : le dollar, aux taux de SasPay), pays et réseaux SasPay,
-- paiements convertis pour les comptes en dollars, paliers de l'île qui ne baissent jamais.
-- Partie 1 : structure (prisma migrate diff). Partie 2 : garde-fous écrits à la main.
-- Partie 3 : données de départ (taux, monnaies, pays, réseaux, prix) relues chez SasPay le jour même.

-- AlterTable
ALTER TABLE "country" ADD COLUMN     "keepsLeadingZero" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "island" ADD COLUMN     "bigCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "smallCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable : colonnes remplies plus bas pour les paiements déjà là
ALTER TABLE "payment" ADD COLUMN     "accountRate" BIGINT,
ADD COLUMN     "checkoutUrl" TEXT,
ADD COLUMN     "network" TEXT,
ADD COLUMN     "payAmount" BIGINT,
ADD COLUMN     "payCurrency" CHAR(3),
ADD COLUMN     "payRate" BIGINT;

-- AlterTable
ALTER TABLE "playerProfile" ADD COLUMN     "networkCode" TEXT;

-- AlterTable : colonnes remplies plus bas pour les objets déjà là
ALTER TABLE "shopItem" ADD COLUMN     "priceUsd" BIGINT,
ADD COLUMN     "unlockAtUsd" BIGINT;

-- CreateTable
CREATE TABLE "exchangeRate" (
    "id" BIGSERIAL NOT NULL,
    "currencyCode" CHAR(3) NOT NULL,
    "unitsPerUsd" BIGINT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceRate" TEXT NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exchangeRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paymentNetwork" (
    "code" TEXT NOT NULL,
    "countryCode" CHAR(2) NOT NULL,
    "currencyCode" CHAR(3) NOT NULL,
    "providerCountry" CHAR(2) NOT NULL,
    "name" TEXT NOT NULL,
    "payinAvailable" BOOLEAN NOT NULL,
    "payoutAvailable" BOOLEAN NOT NULL,
    "otpRequired" BOOLEAN NOT NULL DEFAULT false,
    "otpInstructions" TEXT NOT NULL DEFAULT '',
    "payinFees" JSONB NOT NULL DEFAULT '[]',
    "payoutFees" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "paymentNetwork_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE INDEX "exchangeRate_currencyCode_createdAt_idx" ON "exchangeRate"("currencyCode", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "paymentNetwork_countryCode_idx" ON "paymentNetwork"("countryCode");

-- AddForeignKey
ALTER TABLE "exchangeRate" ADD CONSTRAINT "exchangeRate_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "currency"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "paymentNetwork" ADD CONSTRAINT "paymentNetwork_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "paymentNetwork" ADD CONSTRAINT "paymentNetwork_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "currency"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_networkCode_fkey" FOREIGN KEY ("networkCode") REFERENCES "paymentNetwork"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Paiements déjà là : payés dans la monnaie du compte, sans conversion, au taux de départ de
-- leur monnaie (celui de SasPay le 2026-12-10, inséré plus bas dans exchangeRate).
UPDATE "payment" p SET "payCurrency" = p."currency", "payAmount" = p."providerAmount",
    "accountRate" = r."rate", "payRate" = r."rate"
FROM (VALUES ('CDF', 2268345242), ('XOF', 568080098), ('XAF', 568070096), ('USD', 1000000))
    AS r("code", "rate")
WHERE r."code" = p."currency";
ALTER TABLE "payment" ALTER COLUMN "payCurrency" SET NOT NULL,
    ALTER COLUMN "payAmount" SET NOT NULL,
    ALTER COLUMN "accountRate" SET NOT NULL,
    ALTER COLUMN "payRate" SET NOT NULL;

-- Objets déjà là : seuil et prix de référence en dollars = leur ligne USD.
UPDATE "shopItem" s SET "unlockAtUsd" = p."unlockAt", "priceUsd" = p."price"
FROM "shopItemPrice" p WHERE p."shopItemId" = s."id" AND p."currencyCode" = 'USD';
ALTER TABLE "shopItem" ALTER COLUMN "unlockAtUsd" SET NOT NULL, ALTER COLUMN "priceUsd" SET NOT NULL;


-- ============================================================================================
-- Partie 2 : garde-fous
-- ============================================================================================

-- Ledger : la position de change peut être négative, comme les contreparties.
ALTER TABLE "ledgerAccount" DROP CONSTRAINT "ledgerAccount_negative_check";
ALTER TABLE "ledgerAccount" ADD CONSTRAINT "ledgerAccount_negative_check"
    CHECK (("kind" IN ('PARTNER_FLOAT', 'IN_TRANSIT', 'FX_POSITION')) = "allowNegative");

-- Taux : historique complet, jamais modifié. Le dollar vaut toujours 1.
ALTER TABLE "exchangeRate" ADD CONSTRAINT "exchangeRate_values_check" CHECK (
    "unitsPerUsd" > 0 AND "source" IN ('saspay', 'manual') AND char_length("sourceRate") BETWEEN 1 AND 64
    AND ("currencyCode" <> 'USD' OR "unitsPerUsd" = 1000000)
);
CREATE TRIGGER "exchangeRate_immutable" BEFORE UPDATE OR DELETE ON "exchangeRate"
    FOR EACH ROW EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "exchangeRate_no_truncate" BEFORE TRUNCATE ON "exchangeRate"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- Réseaux : un opérateur paie dans la monnaie de son pays ou en dollars.
ALTER TABLE "paymentNetwork" ADD CONSTRAINT "paymentNetwork_values_check" CHECK (
    "code" ~ '^[a-z][a-z0-9_]{1,47}$' AND "providerCountry" ~ '^[A-Z]{2}$' AND char_length("name") BETWEEN 1 AND 120
);
CREATE FUNCTION "ilot_payment_network_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."currencyCode" <> 'USD'
        AND NEW."currencyCode" <> (SELECT "currencyCode" FROM "country" WHERE "code" = NEW."countryCode") THEN
        RAISE EXCEPTION 'ilot: network % pays in %, not the currency of %', NEW."code", NEW."currencyCode", NEW."countryCode"
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "paymentNetwork_guard" BEFORE INSERT OR UPDATE ON "paymentNetwork"
    FOR EACH ROW EXECUTE FUNCTION "ilot_payment_network_guard"();

-- Un pays ne s'ouvre qu'avec au moins un opérateur qui accepte les dépôts.
CREATE FUNCTION "ilot_country_open_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."isOpen" AND NOT OLD."isOpen" AND NOT EXISTS (
        SELECT 1 FROM "paymentNetwork" WHERE "countryCode" = NEW."code" AND "payinAvailable"
    ) THEN
        RAISE EXCEPTION 'ilot: country % has no payment network', NEW."code" USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "country_open_guard" BEFORE UPDATE OF "isOpen" ON "country"
    FOR EACH ROW EXECUTE FUNCTION "ilot_country_open_guard"();

-- Profil : l'opérateur retenu est un opérateur de son pays.
CREATE OR REPLACE FUNCTION "ilot_check_player_profile"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    country_row RECORD;
BEGIN
    SELECT "currencyCode", "dialCode" INTO country_row FROM "country" WHERE "code" = NEW."countryCode";
    IF NEW."currencyCode" <> 'USD' AND NEW."currencyCode" <> country_row."currencyCode" THEN
        RAISE EXCEPTION 'ilot: currency % is not allowed in country %', NEW."currencyCode", NEW."countryCode"
            USING ERRCODE = 'check_violation';
    END IF;
    IF left(NEW."mobileMoneyNumber", char_length(country_row."dialCode")) <> country_row."dialCode" THEN
        RAISE EXCEPTION 'ilot: mobile money number must start with %', country_row."dialCode"
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."networkCode" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "paymentNetwork" WHERE "code" = NEW."networkCode" AND "countryCode" = NEW."countryCode"
    ) THEN
        RAISE EXCEPTION 'ilot: network % is not a network of %', NEW."networkCode", NEW."countryCode"
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

-- Boutique : seuil et prix de référence en dollars.
ALTER TABLE "shopItem" ADD CONSTRAINT "shopItem_usd_check" CHECK ("unlockAtUsd" >= 0 AND "priceUsd" > 0);

-- Paiements : montant payé par le mobile money, et taux appliqués. Sans conversion, le montant
-- payé est celui du compte et les deux taux sont égaux.
ALTER TABLE "payment" ADD CONSTRAINT "payment_pay_check" CHECK (
    "payAmount" > 0 AND "accountRate" > 0 AND "payRate" > 0 AND "payCurrency" ~ '^[A-Z]{3}$'
    AND ("payCurrency" <> "currency" OR ("payAmount" = "providerAmount" AND "payRate" = "accountRate"))
    AND ("network" IS NULL OR "network" ~ '^[a-z][a-z0-9_]{1,47}$')
    AND ("checkoutUrl" IS NULL OR "checkoutUrl" ~ '^https://')
);

CREATE OR REPLACE FUNCTION "ilot_payment_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'ilot: payments are never deleted' USING ERRCODE = 'restrict_violation';
    END IF;
    IF (NEW."id", NEW."userId", NEW."kind", NEW."provider", NEW."currency", NEW."amount", NEW."fee",
        NEW."providerAmount", NEW."ledgerAmount", NEW."feeRateBps", NEW."feeMode", NEW."mobileMoneyNumber",
        NEW."idempotencyKey", NEW."holdJournalId", NEW."expiresAt", NEW."createdAt",
        NEW."payCurrency", NEW."payAmount", NEW."accountRate", NEW."payRate", NEW."network")
       IS DISTINCT FROM
       (OLD."id", OLD."userId", OLD."kind", OLD."provider", OLD."currency", OLD."amount", OLD."fee",
        OLD."providerAmount", OLD."ledgerAmount", OLD."feeRateBps", OLD."feeMode", OLD."mobileMoneyNumber",
        OLD."idempotencyKey", OLD."holdJournalId", OLD."expiresAt", OLD."createdAt",
        OLD."payCurrency", OLD."payAmount", OLD."accountRate", OLD."payRate", OLD."network") THEN
        RAISE EXCEPTION 'ilot: payment amounts and references are fixed at creation'
            USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD."providerRef" IS NOT NULL AND NEW."providerRef" IS DISTINCT FROM OLD."providerRef" THEN
        RAISE EXCEPTION 'ilot: payment providerRef is set only once' USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD."checkoutUrl" IS NOT NULL AND NEW."checkoutUrl" IS DISTINCT FROM OLD."checkoutUrl" THEN
        RAISE EXCEPTION 'ilot: payment checkoutUrl is set only once' USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD."settleJournalId" IS NOT NULL AND NEW."settleJournalId" IS DISTINCT FROM OLD."settleJournalId" THEN
        RAISE EXCEPTION 'ilot: payment settleJournalId is set only once' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW."status" <> OLD."status" AND NOT (
        (OLD."status" = 'CREATED' AND NEW."status" IN ('PENDING', 'FAILED'))
        OR (OLD."status" = 'PENDING' AND NEW."status" IN ('SUCCEEDED', 'FAILED', 'EXPIRED'))
        -- Confirmation tardive d'un dépôt expiré de notre côté : l'argent a bien été payé.
        OR (OLD."status" = 'EXPIRED' AND NEW."status" = 'SUCCEEDED')
        OR (OLD."status" = 'SUCCEEDED' AND NEW."status" = 'REVERSED')
    ) THEN
        RAISE EXCEPTION 'ilot: payment status % -> % is not allowed', OLD."status", NEW."status"
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

-- Île : petits et grands paliers atteints, tenus par la base. Ils ne baissent jamais : quand un
-- taux relève un seuil, l'îlot garde sa taille, sa maison et ses éléments (D2).
ALTER TABLE "island" ADD CONSTRAINT "island_counts_check" CHECK ("smallCount" >= 0 AND "bigCount" >= 0);

CREATE FUNCTION "ilot_island_counts"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    small bigint;
    big bigint;
BEGIN
    SELECT "smallMilestone", "bigMilestone" INTO small, big FROM "currency" WHERE "code" = NEW."currencyCode";
    IF TG_OP = 'INSERT' THEN
        NEW."smallCount" := NEW."record" / small;
        NEW."bigCount" := NEW."record" / big;
    ELSE
        NEW."smallCount" := GREATEST(OLD."smallCount", NEW."record" / small);
        NEW."bigCount" := GREATEST(OLD."bigCount", NEW."record" / big);
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "island_counts" BEFORE INSERT OR UPDATE ON "island"
    FOR EACH ROW EXECUTE FUNCTION "ilot_island_counts"();

-- Îles déjà là : compteurs aux seuils actuels, avant le passage aux seuils en dollars.
UPDATE "island" SET "smallCount" = "smallCount";

-- Nouveaux seuils d'une monnaie : les compteurs des îles montent si besoin, ne baissent jamais.
CREATE FUNCTION "ilot_currency_thresholds"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "island" SET "smallCount" = "smallCount" WHERE "currencyCode" = NEW."code";
    RETURN NULL;
END;
$$;
CREATE TRIGGER "currency_thresholds" AFTER UPDATE OF "smallMilestone", "bigMilestone" ON "currency"
    FOR EACH ROW EXECUTE FUNCTION "ilot_currency_thresholds"();

-- Événements de record : paliers franchis d'après les compteurs (et non plus les seuils du jour).
CREATE OR REPLACE FUNCTION "ilot_island_record_event"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    previous bigint := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD."record" END;
    previous_small integer := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD."smallCount" END;
BEGIN
    IF NEW."record" > previous THEN
        INSERT INTO "islandRecordEvent"
            ("userId", "currencyCode", "oldRecord", "newRecord", "smallCrossed", "bigAfter", "createdAt")
        VALUES (NEW."userId", NEW."currencyCode", previous, NEW."record",
                NEW."smallCount" - previous_small, NEW."bigCount", "ilot_utc_now"());
    END IF;
    RETURN NULL;
END;
$$;

-- Éléments gratuits : autant que de petits paliers atteints.
CREATE OR REPLACE FUNCTION "ilot_placed_item_insert_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    earned integer;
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
    SELECT i."smallCount" INTO earned FROM "island" i WHERE i."userId" = NEW."userId" FOR UPDATE;
    SELECT count(*) INTO placed FROM "placedItem" WHERE "userId" = NEW."userId" AND "source" = 'MILESTONE';
    IF earned IS NULL OR placed + 1 > earned THEN
        RAISE EXCEPTION 'placedItem: no milestone item left to place' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

-- Achats : un objet se débloque quand le record atteint son seuil du jour, ou quand les petits
-- paliers déjà gagnés valent son seuil en dollars. Un objet débloqué ne se reverrouille donc pas
-- quand la monnaie baisse et que son seuil monte.
CREATE OR REPLACE FUNCTION "ilot_purchase_insert_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    item "shopItem"%ROWTYPE;
    listed "shopItemPrice"%ROWTYPE;
    island_record bigint;
    island_small integer;
    island_currency char(3);
    player_country char(2);
    small_usd bigint;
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

    SELECT "record", "smallCount", "currencyCode" INTO island_record, island_small, island_currency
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
    SELECT ("value"->>'smallMilestone')::bigint INTO small_usd FROM "setting"
    WHERE "key" = 'amounts.usd' AND "validFrom" <= "ilot_utc_now"()
    ORDER BY "validFrom" DESC, "id" DESC LIMIT 1;
    IF island_record < listed."unlockAt"
        AND (small_usd IS NULL OR island_small::bigint * small_usd < item."unlockAtUsd") THEN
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

-- Numéros dont le 0 initial fait partie du numéro (« +229 01 97 50 50 50 »).
UPDATE "country" SET "keepsLeadingZero" = true WHERE "code" IN ('BJ', 'CI', 'CG', 'GA');


-- ============================================================================================
-- Partie 3 : données de départ (SasPay, 2026-12-10)
-- ============================================================================================

-- Montants de référence, en cents de dollar : chaque monnaie en reçoit l'équivalent au taux du
-- jour (arrondi à 3 chiffres significatifs). Remplacent payments.limits et
-- leaderboards.streakMinDeposit, qui restent dans l'historique.
INSERT INTO "setting" ("key", "value", "note") VALUES
    ('amounts.usd', '{
        "smallMilestone": "500", "bigMilestone": "5000",
        "minDeposit": "100", "maxDeposit": "50000",
        "minWithdrawal": "100", "maxWithdrawal": "50000",
        "streakMinDeposit": "100"
    }', 'Montants de référence en cents de dollar, convertis au taux SasPay du jour (choix du porteur du 2026-12-10)');

-- Nouvelles monnaies : paliers de 5 $ et 50 $ au taux de départ.
INSERT INTO "currency" ("code", "symbol", "decimals", "smallMilestone", "bigMilestone", "updatedAt") VALUES
    ('GHS', 'GH₵', 2, 5740, 57400, CURRENT_TIMESTAMP),
    ('GNF', 'FG', 0, 44200, 442000, CURRENT_TIMESTAMP),
    ('KES', 'KSh', 0, 649, 6490, CURRENT_TIMESTAMP),
    ('MWK', 'MK', 0, 8670, 86700, CURRENT_TIMESTAMP),
    ('MZN', 'MT', 0, 318, 3180, CURRENT_TIMESTAMP),
    ('NGN', '₦', 0, 6630, 66300, CURRENT_TIMESTAMP),
    ('RWF', 'FRw', 0, 7360, 73600, CURRENT_TIMESTAMP),
    ('SLE', 'Le', 0, 114, 1140, CURRENT_TIMESTAMP),
    ('TZS', 'TSh', 0, 13100, 131000, CURRENT_TIMESTAMP),
    ('UGX', 'USh', 0, 19500, 195000, CURRENT_TIMESTAMP),
    ('ZMW', 'K', 2, 9840, 98400, CURRENT_TIMESTAMP);

-- Monnaies déjà là : mêmes paliers en dollars (les compteurs des îles ne baissent pas).
UPDATE "currency" SET "smallMilestone" = 11300, "bigMilestone" = 113000, "updatedAt" = CURRENT_TIMESTAMP WHERE "code" = 'CDF';
UPDATE "currency" SET "smallMilestone" = 2840, "bigMilestone" = 28400, "updatedAt" = CURRENT_TIMESTAMP WHERE "code" = 'XOF';
UPDATE "currency" SET "smallMilestone" = 2840, "bigMilestone" = 28400, "updatedAt" = CURRENT_TIMESTAMP WHERE "code" = 'XAF';

-- Taux de départ : ceux de SasPay le 2026-12-10 (GET /exchange-rates/), en millionièmes.
INSERT INTO "exchangeRate" ("currencyCode", "unitsPerUsd", "source", "sourceRate", "observedAt") VALUES
    ('USD', 1000000, 'manual', 'USD>USD 1', '2026-12-10 00:00:00'),
    ('GHS', 11472701, 'saspay', 'GHS>USD 0.08716343', '2026-12-10 10:25:14'),
    ('GNF', 8836264028, 'saspay', 'GNF>USD 0.00011317', '2026-12-10 10:25:14'),
    ('KES', 129712453, 'saspay', 'KES>USD 0.00770936', '2026-12-10 10:25:22'),
    ('MWK', 1733673133, 'saspay', 'MWK>USD 0.00057681', '2026-12-10 10:25:32'),
    ('MZN', 63550005, 'saspay', 'MZN>USD 0.01573564', '2026-12-10 10:25:32'),
    ('NGN', 1325679742, 'saspay', 'NGN>USD 0.00075433', '2026-12-10 10:25:33'),
    ('RWF', 1470999250, 'saspay', 'RWF>USD 0.00067981', '2026-12-10 10:25:36'),
    ('SLE', 22872827, 'saspay', 'SLE>USD 0.04372000', '2026-12-10 10:25:37'),
    ('TZS', 2627982760, 'saspay', 'TZS>USD 0.00038052', '2026-12-10 10:25:41'),
    ('UGX', 3908234650, 'saspay', 'UGX>USD 0.00025587', '2026-12-10 10:25:41'),
    ('ZMW', 19680004, 'saspay', 'USD>ZMW 19.68000369', '2026-12-10 10:25:41'),
    ('CDF', 2268345242, 'saspay', 'CDF>USD 0.00044085', '2026-12-10 10:25:07'),
    ('XOF', 568080098, 'saspay', 'USD>XOF 568.08009829', '2026-12-10 10:25:41'),
    ('XAF', 568070096, 'saspay', 'USD>XAF 568.07009611', '2026-12-10 10:25:41');

-- Pays SasPay ajoutés, tous fermés.
INSERT INTO "country" ("code", "currencyCode", "defaultLocale", "timeZone", "dialCode", "updatedAt") VALUES
    ('GH', 'GHS', 'en', 'Africa/Accra', '+233', CURRENT_TIMESTAMP),
    ('GN', 'GNF', 'fr', 'Africa/Conakry', '+224', CURRENT_TIMESTAMP),
    ('KE', 'KES', 'en', 'Africa/Nairobi', '+254', CURRENT_TIMESTAMP),
    ('MW', 'MWK', 'en', 'Africa/Blantyre', '+265', CURRENT_TIMESTAMP),
    ('MZ', 'MZN', 'en', 'Africa/Maputo', '+258', CURRENT_TIMESTAMP),
    ('NG', 'NGN', 'en', 'Africa/Lagos', '+234', CURRENT_TIMESTAMP),
    ('RW', 'RWF', 'en', 'Africa/Kigali', '+250', CURRENT_TIMESTAMP),
    ('SL', 'SLE', 'en', 'Africa/Freetown', '+232', CURRENT_TIMESTAMP),
    ('TZ', 'TZS', 'en', 'Africa/Dar_es_Salaam', '+255', CURRENT_TIMESTAMP),
    ('UG', 'UGX', 'en', 'Africa/Kampala', '+256', CURRENT_TIMESTAMP),
    ('ZM', 'ZMW', 'en', 'Africa/Lusaka', '+260', CURRENT_TIMESTAMP);

-- Réseaux du compte marchand (GET /pricing/my-rates/ du 2026-12-10). Cartes, crypto et
-- virements bancaires nigérians (compte virtuel) ne sont pas proposés pour l’instant.
INSERT INTO "paymentNetwork" ("code", "countryCode", "currencyCode", "providerCountry", "name", "payinAvailable", "payoutAvailable", "otpRequired", "otpInstructions", "payinFees", "payoutFees", "updatedAt") VALUES
    ('afrimoney_cd', 'CD', 'CDF', 'CD', 'Afrimoney Congo', true, true, false, '', '[{"min_fee":44,"min_fee_basis_amount":799,"min_amount":0,"max_amount":100000000,"currency":"CDF","percent":5.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"CDF","percent":3.8,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('airtel_cd', 'CD', 'CDF', 'CD', 'Airtel Congo', true, true, false, '', '[{"min_fee":36,"min_fee_basis_amount":799,"min_amount":0,"max_amount":100000000,"currency":"CDF","percent":4.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"CDF","percent":2,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('airtel_cd_usd', 'CD', 'USD', 'XC', 'Airtel Congo (USD)', true, true, false, '', '[{"min_fee":0.06,"min_fee_basis_amount":1,"min_amount":1,"max_amount":30000,"currency":"USD","percent":4.7,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":0.04,"min_fee_basis_amount":1,"min_amount":1,"max_amount":2500,"currency":"USD","percent":3.2,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('airtel_cg', 'CG', 'XAF', 'CG', 'Airtel Congo Brazzaville', true, true, false, '', '[{"min_fee":12,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":5.7,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":1.2,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('airtel_ga', 'GA', 'XAF', 'GA', 'Airtel Gabon', true, true, false, '', '[{"min_fee":8,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":3.7,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":3.2,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('airtel_ke', 'KE', 'KES', 'KE', 'Airtel Money Kenya', true, true, false, '', '[{"min_fee":2,"min_fee_basis_amount":46,"min_amount":0,"max_amount":100000000,"currency":"KES","percent":3.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":152,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"KES","percent":2.5,"fixed":150,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('airtel_mw', 'MW', 'MWK', 'MW', 'Airtel Money Malawi', true, true, false, '', '[]', '[]', CURRENT_TIMESTAMP),
    ('airtel_ne', 'NE', 'XOF', 'NE', 'Airtel Niger', true, true, false, '', '[{"min_fee":11,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":5.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":691,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":4.5,"fixed":0,"floor_amount":690,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('airtel_ng', 'NG', 'NGN', 'NG', 'Airtel Money Nigeria', false, true, false, '', '[]', '[]', CURRENT_TIMESTAMP),
    ('airtel_rw', 'RW', 'RWF', 'RW', 'Airtel Rwanda', true, true, false, '', '[{"min_fee":21,"min_fee_basis_amount":518,"min_amount":0,"max_amount":100000000,"currency":"RWF","percent":4,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"RWF","percent":1,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('airtel_tz', 'TZ', 'TZS', 'TZ', 'Airtel Tanzania', true, true, false, '', '[{"min_fee":47,"min_fee_basis_amount":926,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":6,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('airtel_ug', 'UG', 'UGX', 'UG', 'Airtel Uganda', true, true, false, '', '[{"min_fee":56,"min_fee_basis_amount":1376,"min_amount":0,"max_amount":100000000,"currency":"UGX","percent":4,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":60,"min_fee_basis_amount":200,"min_amount":200,"max_amount":10000000000,"currency":"UGX","percent":5,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('airtel_zm', 'ZM', 'ZMW', 'ZM', 'Airtel Zambia', true, true, false, '', '[]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"ZMW","percent":1,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('celtiis_bj', 'BJ', 'XOF', 'BJ', 'Celtiis Cash Bénin', true, true, false, '', '[{"min_fee":7,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":3.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":80,"min_fee_basis_amount":1000,"min_amount":1000,"max_amount":5000000,"currency":"XOF","percent":3,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('djamo_ci', 'CI', 'XOF', 'CI', 'Djamo Côte d''Ivoire', true, true, false, '', '[{"min_fee":7,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":3.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":1.5,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('djamo_sn', 'SN', 'XOF', 'SN', 'Djamo Sénégal', true, true, false, '', '[{"min_fee":10,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":4.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('expresso_sn', 'SN', 'XOF', 'SN', 'Expresso Sénégal', true, true, false, '', '[{"min_fee":108,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":3.9,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":3.2,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('ezypesa_tz', 'TZ', 'TZS', 'TZ', 'EzyPesa Tanzania', true, true, false, '', '[{"min_fee":42,"min_fee_basis_amount":926,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":4.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":6,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('freemoney_sn', 'SN', 'XOF', 'SN', 'Free Money Senegal', true, true, false, '', '[{"min_fee":9,"min_fee_basis_amount":200,"min_amount":0,"max_amount":1000000000,"currency":"XOF","percent":4.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":10000000,"currency":"XOF","percent":3.7,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('halopesa_tz', 'TZ', 'TZS', 'TZ', 'Halopesa', true, true, false, '', '[{"min_fee":47,"min_fee_basis_amount":926,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":6,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mobi_cash_ml', 'ML', 'XOF', 'ML', 'Mobi Cash Mali', true, true, false, '', '[{"min_fee":7,"min_fee_basis_amount":200,"min_amount":0,"max_amount":10000000,"currency":"XOF","percent":3.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":10000000,"currency":"XOF","percent":3,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('moov_bf', 'BF', 'XOF', 'BF', 'Moov Burkina Faso', true, true, false, '', '[{"min_fee":10,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":4.5,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('moov_bj', 'BJ', 'XOF', 'BJ', 'Moov Bénin', true, true, false, '', '[{"min_fee":7,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":3.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":2.3,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('moov_ci', 'CI', 'XOF', 'CI', 'Moov Money CI', true, true, false, '', '[{"min_fee":8,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":3.9,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":3.2,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('moov_ga', 'GA', 'XAF', 'GA', 'Moov Money Gabon', true, true, false, '', '[{"min_fee":8,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":3.7,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":711,"min_fee_basis_amount":700,"min_amount":700,"max_amount":100000000,"currency":"XAF","percent":1.5,"fixed":700,"floor_amount":-0.01,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('moov_ml', 'ML', 'XOF', 'ML', 'Moov Money Mali', true, true, false, '', '[{"min_fee":8,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":4,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":10000000,"currency":"XOF","percent":3,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('moov_tg', 'TG', 'XOF', 'TG', 'Moov Money Togo', true, true, false, '', '[{"min_fee":9,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":4.1,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":10000000,"currency":"XOF","percent":3.7,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('movitel_mz', 'MZ', 'MZN', 'MZ', 'Movitel Mozambique', true, true, false, '', '[]', '[]', CURRENT_TIMESTAMP),
    ('mpesa_ke', 'KE', 'KES', 'KE', 'M-Pesa Kenya', true, true, false, '', '[{"min_fee":84,"min_fee_basis_amount":200,"min_amount":200,"max_amount":10000000000,"currency":"KES","percent":4.5,"fixed":75,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":46,"min_fee_basis_amount":200,"min_amount":200,"max_amount":10000000000,"currency":"KES","percent":3,"fixed":40,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mpesa_tz', 'TZ', 'TZS', 'TZ', 'Vodacom Tanzania', true, true, false, '', '[{"min_fee":47,"min_fee_basis_amount":926,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":6,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mtn_bj', 'BJ', 'XOF', 'BJ', 'MTN Bénin', true, true, false, '', '[{"min_fee":7,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":3.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":2.2,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mtn_cg', 'CG', 'XAF', 'CG', 'MTN Congo Brazzaville', true, true, false, '', '[{"min_fee":12,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":5.7,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":2.2,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mtn_ci', 'CI', 'XOF', 'CI', 'MTN MoMo CI', true, true, false, '', '[{"min_fee":8,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":3.9,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":3.2,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mtn_cm', 'CM', 'XAF', 'CM', 'MTN MoMo Cameroon', true, true, false, '', '[{"min_fee":7,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":3.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":3.2,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mtn_gh', 'GH', 'GHS', 'GH', 'MTN MoMo Ghana', true, true, false, '', '[{"min_fee":2,"min_fee_basis_amount":5,"min_amount":0,"max_amount":100000000,"currency":"GHS","percent":4.2,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"GHS","percent":3,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mtn_gn', 'GN', 'GNF', 'GN', 'MTN MoMo Guinea', true, true, false, '', '[{"min_fee":164,"min_fee_basis_amount":3111,"min_amount":0,"max_amount":100000000,"currency":"GNF","percent":5.25,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"GNF","percent":4,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mtn_ng', 'NG', 'NGN', 'NG', 'MTN Nigeria', false, true, false, '', '[]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":10000000,"currency":"NGN","percent":3,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mtn_rw', 'RW', 'RWF', 'RW', 'MTN MoMo Rwanda', true, true, false, '', '[{"min_fee":25,"min_fee_basis_amount":518,"min_amount":0,"max_amount":100000000,"currency":"RWF","percent":4.6,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":161,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"RWF","percent":1,"fixed":160,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mtn_ug', 'UG', 'UGX', 'UG', 'MTN MoMo Uganda', true, true, false, '', '[{"min_fee":63,"min_fee_basis_amount":1376,"min_amount":0,"max_amount":100000000,"currency":"UGX","percent":4.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":60,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"UGX","percent":5,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('mtn_zm', 'ZM', 'ZMW', 'ZM', 'MTN MoMo Zambia', true, true, false, '', '[]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"ZMW","percent":2,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('orange_bf', 'BF', 'XOF', 'BF', 'Orange Burkina Faso', true, true, true, 'Sur votre téléphone, composez *144*4*6*{amount}# pour obtenir votre code de paiement à usage unique.', '[{"min_fee":10,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":4.5,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('orange_cd', 'CD', 'CDF', 'CD', 'Orange Congo', true, true, false, '', '[{"min_fee":36,"min_fee_basis_amount":799,"min_amount":0,"max_amount":100000000,"currency":"CDF","percent":4.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"CDF","percent":1,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('orange_cd_usd', 'CD', 'USD', 'XC', 'Orange Congo (USD)', true, true, false, '', '[{"min_fee":0.06,"min_fee_basis_amount":1,"min_amount":1,"max_amount":25000,"currency":"USD","percent":4.7,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":0.03,"min_fee_basis_amount":1,"min_amount":1,"max_amount":2500,"currency":"USD","percent":2.2,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('orange_ci', 'CI', 'XOF', 'CI', 'Orange Money CI', true, true, true, 'Sur votre téléphone, composez #144*82# puis choisissez l''option 2 pour obtenir votre code de paiement.', '[{"min_fee":8,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":3.9,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":3.2,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('orange_cm', 'CM', 'XAF', 'CM', 'Orange Money Cameroon', true, true, false, '', '[{"min_fee":7,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":3.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XAF","percent":3.2,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('orange_gn', 'GN', 'GNF', 'GN', 'Orange Money Guinea', true, true, false, '', '[{"min_fee":110,"min_fee_basis_amount":3111,"min_amount":0,"max_amount":10000000,"currency":"GNF","percent":3.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":10000000,"currency":"GNF","percent":3,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('orange_ml', 'ML', 'XOF', 'ML', 'Orange Money Mali', true, true, false, '', '[{"min_fee":8,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":4,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":2.2,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('orange_sl', 'SL', 'SLE', 'SL', 'Orange Sierra Leone', true, true, false, '', '[{"min_fee":3,"min_fee_basis_amount":50,"min_amount":50,"max_amount":100000000,"currency":"SLE","percent":5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":53,"min_fee_basis_amount":50,"min_amount":50,"max_amount":1000000000,"currency":"SLE","percent":3.5,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('orange_sn', 'SN', 'XOF', 'SN', 'Orange Money Senegal', true, true, false, '', '[{"min_fee":7,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":3.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":3,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('paydunya_sn', 'SN', 'XOF', 'SN', 'Compte PayDunya', true, true, false, '', '[]', '[]', CURRENT_TIMESTAMP),
    ('tigo_gh', 'GH', 'GHS', 'GH', 'Airtel/Tigo Ghana', true, true, false, '', '[{"min_fee":2,"min_fee_basis_amount":5,"min_amount":0,"max_amount":100000000,"currency":"GHS","percent":4,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"GHS","percent":3,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('tigo_tz', 'TZ', 'TZS', 'TZ', 'Tigo Tanzania', true, true, false, '', '[{"min_fee":47,"min_fee_basis_amount":926,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":6,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('tnm_mw', 'MW', 'MWK', 'MW', 'TNM Mpamba Malawi', true, true, false, '', '[]', '[]', CURRENT_TIMESTAMP),
    ('togocel', 'TG', 'XOF', 'TG', 'Togocel Money', true, true, false, '', '[{"min_fee":9,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":4.1,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":3.2,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('ttcl_tz', 'TZ', 'TZS', 'TZ', 'TTCL Tanzania', true, true, false, '', '[{"min_fee":42,"min_fee_basis_amount":926,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":4.5,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"TZS","percent":6,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('vodacom_cd', 'CD', 'CDF', 'CD', 'Vodacom Congo', true, true, false, '', '[{"min_fee":32,"min_fee_basis_amount":799,"min_amount":0,"max_amount":100000000,"currency":"CDF","percent":4,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"CDF","percent":2,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('vodacom_cd_usd', 'CD', 'USD', 'XC', 'Vodacom Congo (USD)', true, true, false, '', '[{"min_fee":0.05,"min_fee_basis_amount":1,"min_amount":1,"max_amount":2500,"currency":"USD","percent":4.2,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":0.04,"min_fee_basis_amount":1,"min_amount":1,"max_amount":2500,"currency":"USD","percent":3.2,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('vodacom_mz', 'MZ', 'MZN', 'MZ', 'Vodacom Mozambique', true, true, false, '', '[]', '[]', CURRENT_TIMESTAMP),
    ('vodafone_gh', 'GH', 'GHS', 'GH', 'Vodafone Ghana', true, true, false, '', '[{"min_fee":2,"min_fee_basis_amount":5,"min_amount":0,"max_amount":100000000,"currency":"GHS","percent":4,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"GHS","percent":3,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('wave_ci', 'CI', 'XOF', 'CI', 'Wave CI', true, true, false, '', '[{"min_fee":8,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":3.9,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":52,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":3.2,"fixed":50,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('wave_sn', 'SN', 'XOF', 'SN', 'Wave Senegal', true, true, false, '', '[{"min_fee":8,"min_fee_basis_amount":200,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":3.7,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"XOF","percent":5.2,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('wizall_sn', 'SN', 'XOF', 'SN', 'Wizall Senegal', true, true, false, '', '[{"min_fee":11,"min_fee_basis_amount":200,"min_amount":200,"max_amount":100000000,"currency":"XOF","percent":5.25,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', '[{"min_fee":2,"min_fee_basis_amount":1,"min_amount":0,"max_amount":10000000,"currency":"XOF","percent":3,"fixed":0,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP),
    ('zamtel_zm', 'ZM', 'ZMW', 'ZM', 'Zamtel Kwacha', true, true, false, '', '[]', '[{"min_fee":101,"min_fee_basis_amount":1,"min_amount":0,"max_amount":100000000,"currency":"ZMW","percent":2,"fixed":100,"floor_amount":null,"cap_amount":null,"fee_charge_mode":"ADD_ON"}]', CURRENT_TIMESTAMP);

-- Boutique : seuils et prix de référence en dollars (ceux de la ligne USD), puis leur
-- équivalent dans chaque monnaie.
UPDATE "shopItem" SET "unlockAtUsd" = 2500, "priceUsd" = 25 WHERE "id" = 'shop-mango';
UPDATE "shopItem" SET "unlockAtUsd" = 5000, "priceUsd" = 50 WHERE "id" = 'shop-dog';
UPDATE "shopItem" SET "unlockAtUsd" = 10000, "priceUsd" = 75 WHERE "id" = 'shop-fountain';
UPDATE "shopItem" SET "unlockAtUsd" = 15000, "priceUsd" = 100 WHERE "id" = 'shop-birds';
UPDATE "shopItem" SET "unlockAtUsd" = 25000, "priceUsd" = 125 WHERE "id" = 'shop-sailboat';
UPDATE "shopItem" SET "unlockAtUsd" = 50000, "priceUsd" = 250 WHERE "id" = 'shop-fireworks';
INSERT INTO "shopItemPrice" ("shopItemId", "currencyCode", "unlockAt", "price", "updatedAt") VALUES
    ('shop-mango', 'GHS', 28700, 287, CURRENT_TIMESTAMP),
    ('shop-mango', 'GNF', 221000, 2210, CURRENT_TIMESTAMP),
    ('shop-mango', 'KES', 3240, 32, CURRENT_TIMESTAMP),
    ('shop-mango', 'MWK', 43300, 433, CURRENT_TIMESTAMP),
    ('shop-mango', 'MZN', 1590, 16, CURRENT_TIMESTAMP),
    ('shop-mango', 'NGN', 33100, 331, CURRENT_TIMESTAMP),
    ('shop-mango', 'RWF', 36800, 368, CURRENT_TIMESTAMP),
    ('shop-mango', 'SLE', 572, 6, CURRENT_TIMESTAMP),
    ('shop-mango', 'TZS', 65700, 657, CURRENT_TIMESTAMP),
    ('shop-mango', 'UGX', 97700, 977, CURRENT_TIMESTAMP),
    ('shop-mango', 'ZMW', 49200, 492, CURRENT_TIMESTAMP),
    ('shop-mango', 'CDF', 56700, 567, CURRENT_TIMESTAMP),
    ('shop-mango', 'XOF', 14200, 142, CURRENT_TIMESTAMP),
    ('shop-mango', 'XAF', 14200, 142, CURRENT_TIMESTAMP),
    ('shop-mango', 'USD', 2500, 25, CURRENT_TIMESTAMP),
    ('shop-dog', 'GHS', 57400, 574, CURRENT_TIMESTAMP),
    ('shop-dog', 'GNF', 442000, 4420, CURRENT_TIMESTAMP),
    ('shop-dog', 'KES', 6490, 65, CURRENT_TIMESTAMP),
    ('shop-dog', 'MWK', 86700, 867, CURRENT_TIMESTAMP),
    ('shop-dog', 'MZN', 3180, 32, CURRENT_TIMESTAMP),
    ('shop-dog', 'NGN', 66300, 663, CURRENT_TIMESTAMP),
    ('shop-dog', 'RWF', 73600, 735, CURRENT_TIMESTAMP),
    ('shop-dog', 'SLE', 1140, 11, CURRENT_TIMESTAMP),
    ('shop-dog', 'TZS', 131000, 1310, CURRENT_TIMESTAMP),
    ('shop-dog', 'UGX', 195000, 1950, CURRENT_TIMESTAMP),
    ('shop-dog', 'ZMW', 98400, 984, CURRENT_TIMESTAMP),
    ('shop-dog', 'CDF', 113000, 1130, CURRENT_TIMESTAMP),
    ('shop-dog', 'XOF', 28400, 284, CURRENT_TIMESTAMP),
    ('shop-dog', 'XAF', 28400, 284, CURRENT_TIMESTAMP),
    ('shop-dog', 'USD', 5000, 50, CURRENT_TIMESTAMP),
    ('shop-fountain', 'GHS', 115000, 860, CURRENT_TIMESTAMP),
    ('shop-fountain', 'GNF', 884000, 6630, CURRENT_TIMESTAMP),
    ('shop-fountain', 'KES', 13000, 97, CURRENT_TIMESTAMP),
    ('shop-fountain', 'MWK', 173000, 1300, CURRENT_TIMESTAMP),
    ('shop-fountain', 'MZN', 6360, 48, CURRENT_TIMESTAMP),
    ('shop-fountain', 'NGN', 133000, 994, CURRENT_TIMESTAMP),
    ('shop-fountain', 'RWF', 147000, 1100, CURRENT_TIMESTAMP),
    ('shop-fountain', 'SLE', 2290, 17, CURRENT_TIMESTAMP),
    ('shop-fountain', 'TZS', 263000, 1970, CURRENT_TIMESTAMP),
    ('shop-fountain', 'UGX', 391000, 2930, CURRENT_TIMESTAMP),
    ('shop-fountain', 'ZMW', 197000, 1480, CURRENT_TIMESTAMP),
    ('shop-fountain', 'CDF', 227000, 1700, CURRENT_TIMESTAMP),
    ('shop-fountain', 'XOF', 56800, 426, CURRENT_TIMESTAMP),
    ('shop-fountain', 'XAF', 56800, 426, CURRENT_TIMESTAMP),
    ('shop-fountain', 'USD', 10000, 75, CURRENT_TIMESTAMP),
    ('shop-birds', 'GHS', 172000, 1150, CURRENT_TIMESTAMP),
    ('shop-birds', 'GNF', 1330000, 8840, CURRENT_TIMESTAMP),
    ('shop-birds', 'KES', 19500, 130, CURRENT_TIMESTAMP),
    ('shop-birds', 'MWK', 260000, 1730, CURRENT_TIMESTAMP),
    ('shop-birds', 'MZN', 9530, 64, CURRENT_TIMESTAMP),
    ('shop-birds', 'NGN', 199000, 1330, CURRENT_TIMESTAMP),
    ('shop-birds', 'RWF', 221000, 1470, CURRENT_TIMESTAMP),
    ('shop-birds', 'SLE', 3430, 23, CURRENT_TIMESTAMP),
    ('shop-birds', 'TZS', 394000, 2630, CURRENT_TIMESTAMP),
    ('shop-birds', 'UGX', 586000, 3910, CURRENT_TIMESTAMP),
    ('shop-birds', 'ZMW', 295000, 1970, CURRENT_TIMESTAMP),
    ('shop-birds', 'CDF', 340000, 2270, CURRENT_TIMESTAMP),
    ('shop-birds', 'XOF', 85200, 568, CURRENT_TIMESTAMP),
    ('shop-birds', 'XAF', 85200, 568, CURRENT_TIMESTAMP),
    ('shop-birds', 'USD', 15000, 100, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'GHS', 287000, 1430, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'GNF', 2210000, 11000, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'KES', 32400, 162, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'MWK', 433000, 2170, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'MZN', 15900, 79, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'NGN', 331000, 1660, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'RWF', 368000, 1840, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'SLE', 5720, 29, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'TZS', 657000, 3290, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'UGX', 977000, 4890, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'ZMW', 492000, 2460, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'CDF', 567000, 2840, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'XOF', 142000, 710, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'XAF', 142000, 710, CURRENT_TIMESTAMP),
    ('shop-sailboat', 'USD', 25000, 125, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'GHS', 574000, 2870, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'GNF', 4420000, 22100, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'KES', 64900, 324, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'MWK', 867000, 4330, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'MZN', 31800, 159, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'NGN', 663000, 3310, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'RWF', 736000, 3680, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'SLE', 11400, 57, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'TZS', 1310000, 6570, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'UGX', 1950000, 9770, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'ZMW', 984000, 4920, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'CDF', 1130000, 5670, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'XOF', 284000, 1420, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'XAF', 284000, 1420, CURRENT_TIMESTAMP),
    ('shop-fireworks', 'USD', 50000, 250, CURRENT_TIMESTAMP)
ON CONFLICT ("shopItemId", "currencyCode") DO UPDATE SET "unlockAt" = EXCLUDED."unlockAt", "price" = EXCLUDED."price", "updatedAt" = EXCLUDED."updatedAt";
