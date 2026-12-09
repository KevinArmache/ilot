-- Îlot · J1 : ledger en partie double et réglages avec historique.
-- Partie 1 : tables générées par `pnpm db:diff` (Prisma).
-- Partie 2 : garde-fous écrits à la main (contraintes et triggers) que Prisma ne sait pas décrire.
-- Partie 3 : réglages de départ.

-- CreateEnum
CREATE TYPE "LedgerAccountKind" AS ENUM ('USER_AVAILABLE', 'USER_LOCKED', 'FEES_DEPOSIT', 'FEES_WITHDRAWAL', 'FEES_EMERGENCY', 'SHOP_REVENUE', 'PARTNER_FLOAT', 'IN_TRANSIT');
-- CreateEnum
CREATE TYPE "LedgerJournalKind" AS ENUM ('DEPOSIT', 'WITHDRAWAL', 'LOCK', 'UNLOCK', 'EMERGENCY_UNLOCK', 'PURCHASE', 'REVERSAL', 'ADJUSTMENT');
-- CreateTable
CREATE TABLE "ledgerAccount" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" "LedgerAccountKind" NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "userId" TEXT,
    "balance" BIGINT NOT NULL DEFAULT 0,
    "allowNegative" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ledgerAccount_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ledgerJournal" (
    "id" TEXT NOT NULL,
    "kind" "LedgerJournalKind" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "payloadHash" CHAR(64) NOT NULL,
    "reversesId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ledgerJournal_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ledgerEntry" (
    "id" BIGSERIAL NOT NULL,
    "journalId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ledgerEntry_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "setting" (
    "id" BIGSERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "setting_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "ledgerAccount_key_key" ON "ledgerAccount"("key");
-- CreateIndex
CREATE INDEX "ledgerAccount_userId_idx" ON "ledgerAccount"("userId");
-- CreateIndex
CREATE UNIQUE INDEX "ledgerAccount_id_currency_key" ON "ledgerAccount"("id", "currency");
-- CreateIndex
CREATE UNIQUE INDEX "ledgerJournal_idempotencyKey_key" ON "ledgerJournal"("idempotencyKey");
-- CreateIndex
CREATE UNIQUE INDEX "ledgerJournal_reversesId_key" ON "ledgerJournal"("reversesId");
-- CreateIndex
CREATE INDEX "ledgerJournal_createdAt_idx" ON "ledgerJournal"("createdAt");
-- CreateIndex
CREATE INDEX "ledgerEntry_journalId_idx" ON "ledgerEntry"("journalId");
-- CreateIndex
CREATE INDEX "ledgerEntry_accountId_idx" ON "ledgerEntry"("accountId");
-- CreateIndex
CREATE INDEX "setting_key_validFrom_idx" ON "setting"("key", "validFrom" DESC);
-- AddForeignKey
ALTER TABLE "ledgerAccount" ADD CONSTRAINT "ledgerAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "ledgerJournal" ADD CONSTRAINT "ledgerJournal_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "ledgerJournal"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "ledgerJournal" ADD CONSTRAINT "ledgerJournal_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "ledgerEntry" ADD CONSTRAINT "ledgerEntry_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "ledgerJournal"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "ledgerEntry" ADD CONSTRAINT "ledgerEntry_accountId_currency_fkey" FOREIGN KEY ("accountId", "currency") REFERENCES "ledgerAccount"("id", "currency") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "setting" ADD CONSTRAINT "setting_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ============================================================================================
-- Partie 2 : garde-fous du ledger, valables même si le code de l'application a un bug.
-- ============================================================================================

-- Comptes : code monnaie ISO 4217, propriétaire cohérent avec le type, découvert réservé aux
-- contreparties, et jamais de solde négatif ailleurs.
ALTER TABLE "ledgerAccount" ADD CONSTRAINT "ledgerAccount_currency_check"
    CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "ledgerAccount" ADD CONSTRAINT "ledgerAccount_owner_check"
    CHECK (("kind" IN ('USER_AVAILABLE', 'USER_LOCKED')) = ("userId" IS NOT NULL));
ALTER TABLE "ledgerAccount" ADD CONSTRAINT "ledgerAccount_negative_check"
    CHECK (("kind" IN ('PARTNER_FLOAT', 'IN_TRANSIT')) = "allowNegative");
ALTER TABLE "ledgerAccount" ADD CONSTRAINT "ledgerAccount_balance_check"
    CHECK ("allowNegative" OR "balance" >= 0);

-- Lignes : jamais de montant nul. Journaux : seule une écriture inverse désigne le journal annulé.
ALTER TABLE "ledgerEntry" ADD CONSTRAINT "ledgerEntry_amount_check" CHECK ("amount" <> 0);
ALTER TABLE "ledgerJournal" ADD CONSTRAINT "ledgerJournal_reversal_check"
    CHECK (("kind" = 'REVERSAL') = ("reversesId" IS NOT NULL));
ALTER TABLE "setting" ADD CONSTRAINT "setting_key_check" CHECK ("key" ~ '^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)*$');

-- Immuabilité : une ligne, un journal ou un réglage enregistré ne se modifie ni ne s'efface.
-- Une erreur se corrige par une écriture inverse ; un réglage change par une nouvelle ligne.
CREATE FUNCTION "ilot_forbid_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'ilot: % on "%" is not allowed, rows are immutable', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "ledgerEntry_immutable" BEFORE UPDATE OR DELETE ON "ledgerEntry"
    FOR EACH ROW EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "ledgerEntry_no_truncate" BEFORE TRUNCATE ON "ledgerEntry"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "ledgerJournal_immutable" BEFORE UPDATE OR DELETE ON "ledgerJournal"
    FOR EACH ROW EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "ledgerJournal_no_truncate" BEFORE TRUNCATE ON "ledgerJournal"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "setting_immutable" BEFORE UPDATE OR DELETE ON "setting"
    FOR EACH ROW EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "setting_no_truncate" BEFORE TRUNCATE ON "setting"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "ledgerAccount_no_truncate" BEFORE TRUNCATE ON "ledgerAccount"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- Soldes : chaque ligne ajoutée met à jour le solde de son compte. La mise à jour prend un
-- verrou sur la ligne du compte : deux retraits simultanés passent l'un après l'autre, et le
-- second échoue sur ledgerAccount_balance_check si le solde ne suffit plus.
CREATE FUNCTION "ilot_ledger_apply_entry"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('ilot.ledger_posting', 'on', true);
    UPDATE "ledgerAccount" SET "balance" = "balance" + NEW."amount" WHERE "id" = NEW."accountId";
    PERFORM set_config('ilot.ledger_posting', 'off', true);
    RETURN NEW;
END;
$$;

CREATE TRIGGER "ledgerEntry_apply" AFTER INSERT ON "ledgerEntry"
    FOR EACH ROW EXECUTE FUNCTION "ilot_ledger_apply_entry"();

-- Un compte naît à zéro, et seul le trigger ci-dessus change son solde. Son identité
-- (clé, type, monnaie, joueur, découvert autorisé) ne change jamais. Un compte qui a des
-- lignes ne peut pas être supprimé (clé étrangère).
CREATE FUNCTION "ilot_ledger_guard_account"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."balance" <> 0 THEN
            RAISE EXCEPTION 'ilot: a ledger account starts at zero' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW."balance" IS DISTINCT FROM OLD."balance"
        AND coalesce(current_setting('ilot.ledger_posting', true), 'off') <> 'on' THEN
        RAISE EXCEPTION 'ilot: ledgerAccount.balance only changes through ledger entries'
            USING ERRCODE = 'restrict_violation';
    END IF;
    IF (NEW."id", NEW."key", NEW."kind", NEW."currency", NEW."userId", NEW."allowNegative", NEW."createdAt")
        IS DISTINCT FROM
        (OLD."id", OLD."key", OLD."kind", OLD."currency", OLD."userId", OLD."allowNegative", OLD."createdAt") THEN
        RAISE EXCEPTION 'ilot: a ledger account identity never changes' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "ledgerAccount_guard" BEFORE INSERT OR UPDATE ON "ledgerAccount"
    FOR EACH ROW EXECUTE FUNCTION "ilot_ledger_guard_account"();

-- Équilibre : à la validation de la transaction, chaque journal a au moins deux lignes et
-- fait 0 dans chaque monnaie ; sinon toute la transaction est annulée. Les deux contrôles sont
-- différés pour permettre d'insérer le journal puis ses lignes ; l'application les rend
-- immédiats après chaque journal (SET CONSTRAINTS ... IMMEDIATE) pour une erreur plus claire.
CREATE FUNCTION "ilot_ledger_check_journal"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    journal_id TEXT;
    line_count INTEGER;
    unbalanced RECORD;
BEGIN
    IF TG_TABLE_NAME = 'ledgerJournal' THEN
        journal_id := NEW."id";
    ELSE
        journal_id := NEW."journalId";
    END IF;

    SELECT count(*) INTO line_count FROM "ledgerEntry" WHERE "journalId" = journal_id;
    IF line_count < 2 THEN
        RAISE EXCEPTION 'ilot: ledger journal % has % line(s), at least 2 are required', journal_id, line_count
            USING ERRCODE = 'check_violation';
    END IF;

    SELECT "currency", sum("amount") AS "total" INTO unbalanced
        FROM "ledgerEntry" WHERE "journalId" = journal_id
        GROUP BY "currency" HAVING sum("amount") <> 0 LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'ilot: ledger journal % is unbalanced in % by %', journal_id, unbalanced."currency", unbalanced."total"
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "ledgerJournal_balanced" AFTER INSERT ON "ledgerJournal"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION "ilot_ledger_check_journal"();
CREATE CONSTRAINT TRIGGER "ledgerEntry_balanced" AFTER INSERT ON "ledgerEntry"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION "ilot_ledger_check_journal"();

-- ============================================================================================
-- Partie 3 : réglages de départ (modifiables dans le panel, avec historique).
-- ============================================================================================

INSERT INTO "setting" ("key", "value", "note") VALUES
    ('fees.deposit.rateBps', '200', 'Frais de dépôt : 2 % (D5)'),
    ('fees.withdrawal.rateBps', '200', 'Frais de retrait : 2 % (D5)'),
    ('fees.emergency.rateBps', '500', 'Frais de déblocage d''urgence : 5 %, pris sur la somme débloquée (D5)'),
    ('fees.mode', '"added"', 'Frais ajoutés au montant : choix du porteur du 2026-12-09 (point ouvert 3)'),
    ('game.houseLevels', '["cabin", "house", "villa", "building", "tower", "skyscraper"]', 'Niveaux de la maison (section 3.2)');
