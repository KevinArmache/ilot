-- Îlot · J2 : pays, monnaies, profils de joueurs, code PIN, journal d'audit.
-- Partie 1 : généré par `pnpm db:diff` (Prisma). Les colonnes téléphone de "user" venaient du
-- plugin phoneNumber, retiré : la connexion se fait par e-mail, le numéro mobile money est
-- désormais dans "playerProfile".
-- Partie 2 : garde-fous écrits à la main. Partie 3 : monnaies et pays de départ (tous fermés).

-- DropIndex
DROP INDEX "user_phoneNumber_key";
-- AlterTable
ALTER TABLE "user" DROP COLUMN "phoneNumber",
DROP COLUMN "phoneNumberVerified";
-- CreateTable
CREATE TABLE "currency" (
    "code" CHAR(3) NOT NULL,
    "symbol" TEXT NOT NULL,
    "decimals" INTEGER NOT NULL,
    "smallMilestone" BIGINT NOT NULL,
    "bigMilestone" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "currency_pkey" PRIMARY KEY ("code")
);
-- CreateTable
CREATE TABLE "country" (
    "code" CHAR(2) NOT NULL,
    "currencyCode" CHAR(3) NOT NULL,
    "defaultLocale" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "dialCode" TEXT NOT NULL,
    "isOpen" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "country_pkey" PRIMARY KEY ("code")
);
-- CreateTable
CREATE TABLE "playerProfile" (
    "userId" TEXT NOT NULL,
    "countryCode" CHAR(2) NOT NULL,
    "currencyCode" CHAR(3) NOT NULL,
    "locale" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "mobileMoneyNumber" TEXT NOT NULL,
    "kycLevel" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "playerProfile_pkey" PRIMARY KEY ("userId")
);
-- CreateTable
CREATE TABLE "userPin" (
    "userId" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "userPin_pkey" PRIMARY KEY ("userId")
);
-- CreateTable
CREATE TABLE "auditLog" (
    "id" BIGSERIAL NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "data" JSONB NOT NULL DEFAULT '{}',
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "auditLog_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "playerProfile_countryCode_idx" ON "playerProfile"("countryCode");
-- CreateIndex
CREATE INDEX "auditLog_actorId_createdAt_idx" ON "auditLog"("actorId", "createdAt");
-- CreateIndex
CREATE INDEX "auditLog_targetType_targetId_idx" ON "auditLog"("targetType", "targetId");
-- CreateIndex
CREATE INDEX "auditLog_createdAt_idx" ON "auditLog"("createdAt");
-- AddForeignKey
ALTER TABLE "country" ADD CONSTRAINT "country_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "currency"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "currency"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "userPin" ADD CONSTRAINT "userPin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- ============================================================================================
-- Partie 2 : garde-fous.
-- ============================================================================================

ALTER TABLE "currency" ADD CONSTRAINT "currency_code_check" CHECK ("code" ~ '^[A-Z]{3}$');
ALTER TABLE "currency" ADD CONSTRAINT "currency_symbol_check" CHECK (char_length("symbol") BETWEEN 1 AND 8);
ALTER TABLE "currency" ADD CONSTRAINT "currency_decimals_check" CHECK ("decimals" BETWEEN 0 AND 4);
ALTER TABLE "currency" ADD CONSTRAINT "currency_milestones_check"
    CHECK ("smallMilestone" > 0 AND "bigMilestone" >= "smallMilestone");

ALTER TABLE "country" ADD CONSTRAINT "country_code_check" CHECK ("code" ~ '^[A-Z]{2}$');
ALTER TABLE "country" ADD CONSTRAINT "country_dialCode_check" CHECK ("dialCode" ~ '^\+[1-9][0-9]{0,3}$');
ALTER TABLE "country" ADD CONSTRAINT "country_defaultLocale_check" CHECK ("defaultLocale" IN ('fr', 'en'));

ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_locale_check" CHECK ("locale" IN ('fr', 'en'));
ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_kycLevel_check" CHECK ("kycLevel" BETWEEN 0 AND 2);
ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_legalName_check" CHECK (char_length("legalName") BETWEEN 2 AND 120);
ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_mobileMoneyNumber_check"
    CHECK ("mobileMoneyNumber" ~ '^\+[1-9][0-9]{7,14}$');

ALTER TABLE "userPin" ADD CONSTRAINT "userPin_failedAttempts_check" CHECK ("failedAttempts" >= 0);

-- Un profil a la monnaie de son pays ou le dollar (D12), et un numéro mobile money du pays.
CREATE FUNCTION "ilot_check_player_profile"() RETURNS trigger LANGUAGE plpgsql AS $$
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
    RETURN NEW;
END;
$$;

CREATE TRIGGER "playerProfile_check" BEFORE INSERT OR UPDATE ON "playerProfile"
    FOR EACH ROW EXECUTE FUNCTION "ilot_check_player_profile"();

-- Journal d'audit : ni modifiable ni effaçable (fonction de la migration *_ledger).
CREATE TRIGGER "auditLog_immutable" BEFORE UPDATE OR DELETE ON "auditLog"
    FOR EACH ROW EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "auditLog_no_truncate" BEFORE TRUNCATE ON "auditLog"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- ============================================================================================
-- Partie 3 : monnaies et pays de départ. Paliers de la section 3.1 (USD en centimes).
-- Tous les pays sont fermés : un pays s'ouvre depuis le panel, avec un partenaire agréé (D8).
-- ============================================================================================

INSERT INTO "currency" ("code", "symbol", "decimals", "smallMilestone", "bigMilestone", "updatedAt") VALUES
    ('CDF', 'FC', 0, 10000, 100000, CURRENT_TIMESTAMP),
    ('XOF', 'FCFA', 0, 3000, 30000, CURRENT_TIMESTAMP),
    ('XAF', 'FCFA', 0, 3000, 30000, CURRENT_TIMESTAMP),
    ('USD', '$', 2, 500, 5000, CURRENT_TIMESTAMP);

INSERT INTO "country" ("code", "currencyCode", "defaultLocale", "timeZone", "dialCode", "updatedAt") VALUES
    ('CD', 'CDF', 'fr', 'Africa/Kinshasa', '+243', CURRENT_TIMESTAMP),
    ('CI', 'XOF', 'fr', 'Africa/Abidjan', '+225', CURRENT_TIMESTAMP),
    ('SN', 'XOF', 'fr', 'Africa/Dakar', '+221', CURRENT_TIMESTAMP),
    ('BJ', 'XOF', 'fr', 'Africa/Porto-Novo', '+229', CURRENT_TIMESTAMP),
    ('TG', 'XOF', 'fr', 'Africa/Lome', '+228', CURRENT_TIMESTAMP),
    ('BF', 'XOF', 'fr', 'Africa/Ouagadougou', '+226', CURRENT_TIMESTAMP),
    ('ML', 'XOF', 'fr', 'Africa/Bamako', '+223', CURRENT_TIMESTAMP),
    ('NE', 'XOF', 'fr', 'Africa/Niamey', '+227', CURRENT_TIMESTAMP),
    ('CM', 'XAF', 'fr', 'Africa/Douala', '+237', CURRENT_TIMESTAMP),
    ('GA', 'XAF', 'fr', 'Africa/Libreville', '+241', CURRENT_TIMESTAMP),
    ('CG', 'XAF', 'fr', 'Africa/Brazzaville', '+242', CURRENT_TIMESTAMP);
