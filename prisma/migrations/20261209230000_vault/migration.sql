-- Îlot · J4 : coffre-fort (blocage jusqu'à une date, fin automatique, déblocage d'urgence).
-- Partie 1 : généré par `prisma migrate diff` depuis le schéma J3.
-- Partie 2 : garde-fous écrits à la main (Prisma ne sait pas les décrire).
-- Partie 3 : réglages de départ.

-- ============================================================================================
-- Partie 1 : tables
-- ============================================================================================
-- CreateEnum
CREATE TYPE "VaultLockStatus" AS ENUM ('ACTIVE', 'RELEASED', 'EMERGENCY_RELEASED');

-- CreateEnum
CREATE TYPE "EmergencyUnlockStatus" AS ENUM ('PENDING', 'CANCELLED', 'EXECUTED', 'SUPERSEDED');

-- CreateTable
CREATE TABLE "vaultLock" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount" BIGINT NOT NULL,
    "unlockDate" DATE NOT NULL,
    "timeZone" TEXT NOT NULL,
    "unlockAt" TIMESTAMP(3) NOT NULL,
    "status" "VaultLockStatus" NOT NULL DEFAULT 'ACTIVE',
    "idempotencyKey" TEXT NOT NULL,
    "lockJournalId" TEXT NOT NULL,
    "releaseJournalId" TEXT,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vaultLock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "emergencyUnlockRequest" (
    "id" TEXT NOT NULL,
    "lockId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "EmergencyUnlockStatus" NOT NULL DEFAULT 'PENDING',
    "amount" BIGINT NOT NULL,
    "fee" BIGINT NOT NULL,
    "released" BIGINT NOT NULL,
    "feeRateBps" INTEGER NOT NULL,
    "executeAt" TIMESTAMP(3) NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "journalId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "executedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "emergencyUnlockRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vaultLock_idempotencyKey_key" ON "vaultLock"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "vaultLock_lockJournalId_key" ON "vaultLock"("lockJournalId");

-- CreateIndex
CREATE UNIQUE INDEX "vaultLock_releaseJournalId_key" ON "vaultLock"("releaseJournalId");

-- CreateIndex
CREATE INDEX "vaultLock_userId_status_idx" ON "vaultLock"("userId", "status");

-- CreateIndex
CREATE INDEX "vaultLock_status_unlockAt_idx" ON "vaultLock"("status", "unlockAt");

-- CreateIndex
CREATE UNIQUE INDEX "emergencyUnlockRequest_idempotencyKey_key" ON "emergencyUnlockRequest"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "emergencyUnlockRequest_journalId_key" ON "emergencyUnlockRequest"("journalId");

-- CreateIndex
CREATE INDEX "emergencyUnlockRequest_lockId_idx" ON "emergencyUnlockRequest"("lockId");

-- CreateIndex
CREATE INDEX "emergencyUnlockRequest_userId_createdAt_idx" ON "emergencyUnlockRequest"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "emergencyUnlockRequest_status_executeAt_idx" ON "emergencyUnlockRequest"("status", "executeAt");

-- AddForeignKey
ALTER TABLE "vaultLock" ADD CONSTRAINT "vaultLock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "vaultLock" ADD CONSTRAINT "vaultLock_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currency"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "vaultLock" ADD CONSTRAINT "vaultLock_lockJournalId_fkey" FOREIGN KEY ("lockJournalId") REFERENCES "ledgerJournal"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "vaultLock" ADD CONSTRAINT "vaultLock_releaseJournalId_fkey" FOREIGN KEY ("releaseJournalId") REFERENCES "ledgerJournal"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "emergencyUnlockRequest" ADD CONSTRAINT "emergencyUnlockRequest_lockId_fkey" FOREIGN KEY ("lockId") REFERENCES "vaultLock"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "emergencyUnlockRequest" ADD CONSTRAINT "emergencyUnlockRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "emergencyUnlockRequest" ADD CONSTRAINT "emergencyUnlockRequest_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "ledgerJournal"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;



-- ============================================================================================
-- Partie 2 : garde-fous
-- ============================================================================================

-- Heure de la base en UTC, comme les colonnes TIMESTAMP(3) écrites par Prisma.
CREATE FUNCTION "ilot_utc_now"() RETURNS timestamp(3) LANGUAGE sql STABLE AS $$
    SELECT (now() AT TIME ZONE 'UTC')::timestamp(3)
$$;

-- Somme portée par un journal sur le compte bloqué d'un joueur (contrôle des écritures liées).
CREATE FUNCTION "ilot_locked_delta"(journal_id text, owner_id text, currency_code char(3))
RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(e."amount"), 0)::bigint
    FROM "ledgerEntry" e
    JOIN "ledgerAccount" a ON a."id" = e."accountId"
    WHERE e."journalId" = journal_id
      AND a."kind" = 'USER_LOCKED' AND a."userId" = owner_id AND a."currency" = currency_code
$$;

-- Blocages : montant positif, monnaie ISO, minuit local à moins de 15 h de minuit UTC, et
-- « actif » si et seulement si aucune écriture de fin.
ALTER TABLE "vaultLock" ADD CONSTRAINT "vaultLock_amount_check" CHECK ("amount" > 0);
ALTER TABLE "vaultLock" ADD CONSTRAINT "vaultLock_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "vaultLock" ADD CONSTRAINT "vaultLock_timeZone_check" CHECK ("timeZone" ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$');
ALTER TABLE "vaultLock" ADD CONSTRAINT "vaultLock_unlockAt_check" CHECK (
    "unlockAt" BETWEEN "unlockDate"::timestamp - interval '15 hours' AND "unlockDate"::timestamp + interval '13 hours'
);
ALTER TABLE "vaultLock" ADD CONSTRAINT "vaultLock_status_check" CHECK (
    ("status" = 'ACTIVE') = ("releaseJournalId" IS NULL)
    AND ("status" = 'ACTIVE') = ("releasedAt" IS NULL)
);

-- Un blocage naît actif, avec une écriture de blocage de son montant exact.
CREATE FUNCTION "ilot_vault_lock_insert_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."status" <> 'ACTIVE' THEN
        RAISE EXCEPTION 'ilot: a vault lock starts ACTIVE' USING ERRCODE = 'check_violation';
    END IF;
    IF (SELECT "kind" FROM "ledgerJournal" WHERE "id" = NEW."lockJournalId") IS DISTINCT FROM 'LOCK'
       OR "ilot_locked_delta"(NEW."lockJournalId", NEW."userId", NEW."currency") <> NEW."amount" THEN
        RAISE EXCEPTION 'ilot: vault lock journal must lock exactly %', NEW."amount"
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "vaultLock_insert_guard" BEFORE INSERT ON "vaultLock"
    FOR EACH ROW EXECUTE FUNCTION "ilot_vault_lock_insert_guard"();

-- Montant, date et écriture de départ figés. Fin à la date prévue : jamais avant (horloge de
-- la base). Fin d'urgence : seulement avec une demande exécutée pour ce blocage.
CREATE FUNCTION "ilot_vault_lock_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'ilot: vault locks are never deleted' USING ERRCODE = 'restrict_violation';
    END IF;
    IF (NEW."id", NEW."userId", NEW."currency", NEW."amount", NEW."unlockDate", NEW."timeZone",
        NEW."unlockAt", NEW."idempotencyKey", NEW."lockJournalId", NEW."createdAt")
       IS DISTINCT FROM
       (OLD."id", OLD."userId", OLD."currency", OLD."amount", OLD."unlockDate", OLD."timeZone",
        OLD."unlockAt", OLD."idempotencyKey", OLD."lockJournalId", OLD."createdAt") THEN
        RAISE EXCEPTION 'ilot: vault lock amount and date are fixed' USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD."status" <> 'ACTIVE' THEN
        IF (NEW."status", NEW."releaseJournalId", NEW."releasedAt")
           IS DISTINCT FROM (OLD."status", OLD."releaseJournalId", OLD."releasedAt") THEN
            RAISE EXCEPTION 'ilot: a released vault lock is final' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW."status" = 'ACTIVE' THEN
        RETURN NEW;
    END IF;
    IF "ilot_locked_delta"(NEW."releaseJournalId", NEW."userId", NEW."currency") <> -NEW."amount" THEN
        RAISE EXCEPTION 'ilot: vault release journal must unlock exactly %', NEW."amount"
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."status" = 'RELEASED' THEN
        IF "ilot_utc_now"() < OLD."unlockAt" THEN
            RAISE EXCEPTION 'ilot: vault lock % is not due before %', OLD."id", OLD."unlockAt"
                USING ERRCODE = 'check_violation';
        END IF;
        IF (SELECT "kind" FROM "ledgerJournal" WHERE "id" = NEW."releaseJournalId") IS DISTINCT FROM 'UNLOCK' THEN
            RAISE EXCEPTION 'ilot: a normal release uses an UNLOCK journal' USING ERRCODE = 'check_violation';
        END IF;
    ELSIF NOT EXISTS (
        SELECT 1 FROM "emergencyUnlockRequest" r
        WHERE r."lockId" = OLD."id" AND r."status" = 'EXECUTED' AND r."journalId" = NEW."releaseJournalId"
    ) THEN
        RAISE EXCEPTION 'ilot: an emergency release needs an executed request' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "vaultLock_guard" BEFORE UPDATE OR DELETE ON "vaultLock"
    FOR EACH ROW EXECUTE FUNCTION "ilot_vault_lock_guard"();
CREATE TRIGGER "vaultLock_no_truncate" BEFORE TRUNCATE ON "vaultLock"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- Demandes de déblocage d'urgence : frais pris sur la somme débloquée, statuts cohérents.
ALTER TABLE "emergencyUnlockRequest" ADD CONSTRAINT "emergencyUnlockRequest_amounts_check" CHECK (
    "amount" > 0 AND "fee" >= 0 AND "released" >= 0 AND "amount" = "fee" + "released"
    AND "feeRateBps" BETWEEN 0 AND 10000
);
ALTER TABLE "emergencyUnlockRequest" ADD CONSTRAINT "emergencyUnlockRequest_status_check" CHECK (
    ("status" = 'EXECUTED') = ("journalId" IS NOT NULL)
    AND ("status" = 'EXECUTED') = ("executedAt" IS NOT NULL)
    AND ("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL)
);

-- Une demande naît en attente, pour un blocage actif du même joueur et de son montant, et une
-- seule à la fois par blocage (le blocage est verrouillé pour départager deux envois).
CREATE FUNCTION "ilot_emergency_insert_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    target "vaultLock"%ROWTYPE;
BEGIN
    IF NEW."status" <> 'PENDING' THEN
        RAISE EXCEPTION 'ilot: an emergency unlock starts PENDING' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO target FROM "vaultLock" WHERE "id" = NEW."lockId" FOR UPDATE;
    IF target."status" IS DISTINCT FROM 'ACTIVE' OR target."userId" <> NEW."userId" OR target."amount" <> NEW."amount" THEN
        RAISE EXCEPTION 'ilot: emergency unlock needs an active lock of the same player and amount'
            USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "emergencyUnlockRequest" WHERE "lockId" = NEW."lockId" AND "status" = 'PENDING'
    ) THEN
        RAISE EXCEPTION 'ilot: an emergency unlock is already pending for lock %', NEW."lockId"
            USING ERRCODE = 'unique_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "emergencyUnlockRequest_insert_guard" BEFORE INSERT ON "emergencyUnlockRequest"
    FOR EACH ROW EXECUTE FUNCTION "ilot_emergency_insert_guard"();

-- Montants et délai figés ; en attente → annulée, exécutée (après le délai) ou remplacée par
-- la fin normale du blocage (date atteinte, sans frais).
CREATE FUNCTION "ilot_emergency_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'ilot: emergency unlocks are never deleted' USING ERRCODE = 'restrict_violation';
    END IF;
    IF (NEW."id", NEW."lockId", NEW."userId", NEW."amount", NEW."fee", NEW."released", NEW."feeRateBps",
        NEW."executeAt", NEW."idempotencyKey", NEW."createdAt")
       IS DISTINCT FROM
       (OLD."id", OLD."lockId", OLD."userId", OLD."amount", OLD."fee", OLD."released", OLD."feeRateBps",
        OLD."executeAt", OLD."idempotencyKey", OLD."createdAt") THEN
        RAISE EXCEPTION 'ilot: emergency unlock amounts and delay are fixed' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW."status" = OLD."status" THEN
        IF (NEW."journalId", NEW."cancelledAt", NEW."executedAt")
           IS DISTINCT FROM (OLD."journalId", OLD."cancelledAt", OLD."executedAt") THEN
            RAISE EXCEPTION 'ilot: emergency unlock outcome is final' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF OLD."status" <> 'PENDING' THEN
        RAISE EXCEPTION 'ilot: emergency unlock status % is final', OLD."status" USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."status" = 'EXECUTED' THEN
        IF "ilot_utc_now"() < OLD."executeAt" THEN
            RAISE EXCEPTION 'ilot: emergency unlock % is not due before %', OLD."id", OLD."executeAt"
                USING ERRCODE = 'check_violation';
        END IF;
        IF (SELECT "kind" FROM "ledgerJournal" WHERE "id" = NEW."journalId") IS DISTINCT FROM 'EMERGENCY_UNLOCK' THEN
            RAISE EXCEPTION 'ilot: an emergency unlock uses an EMERGENCY_UNLOCK journal'
                USING ERRCODE = 'check_violation';
        END IF;
    ELSIF NEW."status" = 'SUPERSEDED' THEN
        IF "ilot_utc_now"() < (SELECT "unlockAt" FROM "vaultLock" WHERE "id" = OLD."lockId") THEN
            RAISE EXCEPTION 'ilot: only a due lock supersedes its emergency unlock' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "emergencyUnlockRequest_guard" BEFORE UPDATE OR DELETE ON "emergencyUnlockRequest"
    FOR EACH ROW EXECUTE FUNCTION "ilot_emergency_guard"();
CREATE TRIGGER "emergencyUnlockRequest_no_truncate" BEFORE TRUNCATE ON "emergencyUnlockRequest"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- ============================================================================================
-- Partie 3 : réglages de départ
-- ============================================================================================

-- Règles PROVISOIRES du coffre-fort : au moins jusqu'à demain, au plus 5 ans, 10 blocages actifs.
INSERT INTO "setting" ("key", "value", "note") VALUES
    ('vault.lockRules', '{"minDays": 1, "maxDays": 1825, "maxActiveLocks": 10}', 'Règles du coffre-fort (provisoires)'),
    ('vault.emergencyDelayHours', '48', 'Délai du déblocage d''urgence, annulable pendant ce temps');
