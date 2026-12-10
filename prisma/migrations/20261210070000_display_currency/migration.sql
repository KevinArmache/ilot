-- 2026-12-10, choix du porteur :
-- 1. Monnaie d'affichage : le joueur choisit la monnaie dans laquelle il voit ses montants, au
--    taux du jour. Vide : celle de son pays. Le compte, lui, ne change pas de monnaie.
-- 2. Plus de ville : le classement local se fait par pays. Le choix de ville et son affichage
--    disparaissent du profil ; l'historique des accords (leaderboardConsent) reste tel quel.

ALTER TABLE "playerProfile" ADD COLUMN "displayCurrencyCode" CHAR(3);
ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_displayCurrencyCode_fkey"
    FOREIGN KEY ("displayCurrencyCode") REFERENCES "currency"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Accord : seule la colonne leaderboardPublic reste, toujours changée par leaderboardConsent.
CREATE OR REPLACE FUNCTION "ilot_profile_leaderboard_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF pg_trigger_depth() = 1 AND (
        (TG_OP = 'INSERT' AND NEW."leaderboardPublic")
        OR (TG_OP = 'UPDATE' AND NEW."leaderboardPublic" IS DISTINCT FROM OLD."leaderboardPublic")
    ) THEN
        RAISE EXCEPTION 'ilot: leaderboard consent changes only through leaderboardConsent'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "ilot_leaderboard_consent_apply"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "playerProfile"
       SET "leaderboardPublic" = (NEW."action" = 'GRANTED'),
           "updatedAt" = "ilot_utc_now"()
     WHERE "userId" = NEW."userId";
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ilot: leaderboard consent needs a player profile' USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN NULL;
END;
$$;

ALTER TABLE "playerProfile" DROP CONSTRAINT "playerProfile_showCity_check";
ALTER TABLE "playerProfile" DROP CONSTRAINT "playerProfile_cityId_fkey";
DROP INDEX "playerProfile_cityId_idx";
ALTER TABLE "playerProfile" DROP COLUMN "cityId",
DROP COLUMN "leaderboardShowCity";

DROP TABLE "city";
