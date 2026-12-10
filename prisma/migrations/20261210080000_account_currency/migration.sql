-- 2026-12-10, choix du porteur : une seule monnaie, celle du compte, que le joueur peut changer
-- dans « Mon compte » (monnaie du pays ou dollar). La monnaie d'affichage disparaît.
-- Au changement, le disponible est converti au taux du jour par la position de change
-- (journal CONVERSION) et le record de l'île passe dans la nouvelle monnaie. Les paliers déjà
-- gagnés restent : l'île ne rétrécit jamais.

-- 1. Monnaie d'affichage retirée.
ALTER TABLE "playerProfile" DROP CONSTRAINT "playerProfile_displayCurrencyCode_fkey";
ALTER TABLE "playerProfile" DROP COLUMN "displayCurrencyCode";

-- 2. Journal de conversion d'une monnaie à l'autre (utilisé seulement après cette migration).
ALTER TYPE "LedgerJournalKind" ADD VALUE 'CONVERSION';

-- 3. Île : le record ne baisse jamais, sauf quand il change de monnaie (10 000 FC deviennent
--    3,50 $ : le nombre baisse, pas la valeur).
CREATE OR REPLACE FUNCTION "ilot_island_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."seed" <> OLD."seed" THEN
        RAISE EXCEPTION 'ilot: island seed is fixed' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."record" < OLD."record" AND NEW."currencyCode" = OLD."currencyCode" THEN
        RAISE EXCEPTION 'ilot: island record never decreases (% < %)', NEW."record", OLD."record"
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

-- 4. Un changement de monnaie n'est pas un nouveau record : aucun événement (classements).
CREATE OR REPLACE FUNCTION "ilot_island_record_event"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    previous bigint := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD."record" END;
    previous_small integer := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD."smallCount" END;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW."currencyCode" <> OLD."currencyCode" THEN
        RETURN NULL;
    END IF;
    IF NEW."record" > previous THEN
        INSERT INTO "islandRecordEvent"
            ("userId", "currencyCode", "oldRecord", "newRecord", "smallCrossed", "bigAfter", "createdAt")
        VALUES (NEW."userId", NEW."currencyCode", previous, NEW."record",
                NEW."smallCount" - previous_small, NEW."bigCount", "ilot_utc_now"());
    END IF;
    RETURN NULL;
END;
$$;

-- 5. Profil et île : toujours dans la même monnaie, vérifié à la fin de la transaction (le
--    changement écrit l'un puis l'autre).
CREATE FUNCTION "ilot_profile_island_currency"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    profile_currency char(3);
    island_currency char(3);
BEGIN
    SELECT "currencyCode" INTO profile_currency FROM "playerProfile" WHERE "userId" = NEW."userId";
    SELECT "currencyCode" INTO island_currency FROM "island" WHERE "userId" = NEW."userId";
    IF profile_currency IS NOT NULL AND island_currency IS NOT NULL AND profile_currency <> island_currency THEN
        RAISE EXCEPTION 'ilot: profile currency % differs from island currency %', profile_currency, island_currency
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER "playerProfile_island_currency" AFTER UPDATE OF "currencyCode" ON "playerProfile"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "ilot_profile_island_currency"();
CREATE CONSTRAINT TRIGGER "island_profile_currency" AFTER UPDATE OF "currencyCode" ON "island"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "ilot_profile_island_currency"();
