-- Îlot · J3 : île (graine et record) et paiements mobile money.
-- Partie 1 : généré par `prisma migrate diff` depuis le schéma J2.
-- Partie 2 : garde-fous écrits à la main (Prisma ne sait pas les décrire).
-- Partie 3 : réglages de départ et îles des joueurs existants.

-- ============================================================================================
-- Partie 1 : tables
-- ============================================================================================
-- CreateEnum
CREATE TYPE "PaymentKind" AS ENUM ('DEPOSIT', 'WITHDRAWAL');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CREATED', 'PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'REVERSED');

-- CreateTable
CREATE TABLE "island" (
    "userId" TEXT NOT NULL,
    "currencyCode" CHAR(3) NOT NULL,
    "seed" INTEGER NOT NULL,
    "record" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "island_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "PaymentKind" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "provider" TEXT NOT NULL,
    "providerRef" TEXT,
    "currency" CHAR(3) NOT NULL,
    "amount" BIGINT NOT NULL,
    "fee" BIGINT NOT NULL,
    "providerAmount" BIGINT NOT NULL,
    "ledgerAmount" BIGINT NOT NULL,
    "feeRateBps" INTEGER NOT NULL,
    "feeMode" TEXT NOT NULL,
    "mobileMoneyNumber" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "holdJournalId" TEXT,
    "settleJournalId" TEXT,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "failureReason" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paymentEvent" (
    "id" BIGSERIAL NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "paymentId" TEXT,
    "status" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paymentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_idempotencyKey_key" ON "payment"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "payment_holdJournalId_key" ON "payment"("holdJournalId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_settleJournalId_key" ON "payment"("settleJournalId");

-- CreateIndex
CREATE INDEX "payment_userId_createdAt_idx" ON "payment"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "payment_status_expiresAt_idx" ON "payment"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_provider_providerRef_key" ON "payment"("provider", "providerRef");

-- CreateIndex
CREATE INDEX "paymentEvent_paymentId_idx" ON "paymentEvent"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "paymentEvent_provider_eventId_key" ON "paymentEvent"("provider", "eventId");

-- AddForeignKey
ALTER TABLE "island" ADD CONSTRAINT "island_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "island" ADD CONSTRAINT "island_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "currency"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_holdJournalId_fkey" FOREIGN KEY ("holdJournalId") REFERENCES "ledgerJournal"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_settleJournalId_fkey" FOREIGN KEY ("settleJournalId") REFERENCES "ledgerJournal"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "paymentEvent" ADD CONSTRAINT "paymentEvent_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payment"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- ============================================================================================
-- Partie 2 : garde-fous
-- ============================================================================================

-- Île : la graine est fixe (même forme pour toujours) et le record ne baisse jamais (D3).
ALTER TABLE "island" ADD CONSTRAINT "island_record_check" CHECK ("record" >= 0);
ALTER TABLE "island" ADD CONSTRAINT "island_seed_check" CHECK ("seed" >= 0);

CREATE FUNCTION "ilot_island_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."seed" <> OLD."seed" THEN
        RAISE EXCEPTION 'ilot: island seed is fixed' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."record" < OLD."record" THEN
        RAISE EXCEPTION 'ilot: island record never decreases (% < %)', NEW."record", OLD."record"
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "island_guard" BEFORE UPDATE ON "island"
    FOR EACH ROW EXECUTE FUNCTION "ilot_island_guard"();

-- Paiements : montants cohérents. Dépôt : payé = crédité + frais. Retrait : débité = envoyé + frais.
ALTER TABLE "payment" ADD CONSTRAINT "payment_amounts_check"
    CHECK ("amount" > 0 AND "fee" >= 0 AND "providerAmount" > 0 AND "ledgerAmount" > 0);
ALTER TABLE "payment" ADD CONSTRAINT "payment_totals_check" CHECK (
    ("kind" = 'DEPOSIT' AND "providerAmount" = "ledgerAmount" + "fee")
    OR ("kind" = 'WITHDRAWAL' AND "ledgerAmount" = "providerAmount" + "fee")
);
ALTER TABLE "payment" ADD CONSTRAINT "payment_fee_check"
    CHECK ("feeRateBps" BETWEEN 0 AND 10000 AND "feeMode" IN ('added', 'deducted'));
ALTER TABLE "payment" ADD CONSTRAINT "payment_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "payment" ADD CONSTRAINT "payment_provider_check" CHECK ("provider" ~ '^[a-z][a-z0-9_-]{1,31}$');
ALTER TABLE "payment" ADD CONSTRAINT "payment_number_check" CHECK ("mobileMoneyNumber" ~ '^\+[1-9][0-9]{7,14}$');
-- Un retrait met son montant de côté dès sa création ; un dépôt ne touche au ledger qu'une fois réussi.
ALTER TABLE "payment" ADD CONSTRAINT "payment_hold_check" CHECK (
    ("kind" = 'DEPOSIT' AND "holdJournalId" IS NULL) OR ("kind" = 'WITHDRAWAL' AND "holdJournalId" IS NOT NULL)
);
-- Réussi : écriture finale obligatoire. Retrait échoué : la mise de côté doit être annulée.
-- Un retrait n'expire jamais tout seul : l'argent est peut-être parti, un administrateur vérifie.
ALTER TABLE "payment" ADD CONSTRAINT "payment_settle_check" CHECK (
    ("status" NOT IN ('SUCCEEDED', 'REVERSED') OR "settleJournalId" IS NOT NULL)
    AND ("kind" = 'DEPOSIT' OR "status" <> 'FAILED' OR "settleJournalId" IS NOT NULL)
    AND NOT ("kind" = 'WITHDRAWAL' AND "status" = 'EXPIRED')
);

-- Machine à états et montants figés.
CREATE FUNCTION "ilot_payment_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'ilot: payments are never deleted' USING ERRCODE = 'restrict_violation';
    END IF;
    IF (NEW."id", NEW."userId", NEW."kind", NEW."provider", NEW."currency", NEW."amount", NEW."fee",
        NEW."providerAmount", NEW."ledgerAmount", NEW."feeRateBps", NEW."feeMode", NEW."mobileMoneyNumber",
        NEW."idempotencyKey", NEW."holdJournalId", NEW."expiresAt", NEW."createdAt")
       IS DISTINCT FROM
       (OLD."id", OLD."userId", OLD."kind", OLD."provider", OLD."currency", OLD."amount", OLD."fee",
        OLD."providerAmount", OLD."ledgerAmount", OLD."feeRateBps", OLD."feeMode", OLD."mobileMoneyNumber",
        OLD."idempotencyKey", OLD."holdJournalId", OLD."expiresAt", OLD."createdAt") THEN
        RAISE EXCEPTION 'ilot: payment amounts and references are fixed at creation'
            USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD."providerRef" IS NOT NULL AND NEW."providerRef" IS DISTINCT FROM OLD."providerRef" THEN
        RAISE EXCEPTION 'ilot: payment providerRef is set only once' USING ERRCODE = 'restrict_violation';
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

CREATE TRIGGER "payment_guard" BEFORE UPDATE OR DELETE ON "payment"
    FOR EACH ROW EXECUTE FUNCTION "ilot_payment_guard"();
CREATE TRIGGER "payment_no_truncate" BEFORE TRUNCATE ON "payment"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- Un paiement naît à l'état CREATED ou PENDING, jamais déjà réussi.
CREATE FUNCTION "ilot_payment_insert_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."status" NOT IN ('CREATED', 'PENDING') OR NEW."settleJournalId" IS NOT NULL THEN
        RAISE EXCEPTION 'ilot: a payment starts as CREATED or PENDING, without settlement'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "payment_insert_guard" BEFORE INSERT ON "payment"
    FOR EACH ROW EXECUTE FUNCTION "ilot_payment_insert_guard"();

-- Notifications des fournisseurs : gardées telles quelles.
ALTER TABLE "paymentEvent" ADD CONSTRAINT "paymentEvent_status_check"
    CHECK ("status" IN ('pending', 'succeeded', 'failed'));
ALTER TABLE "paymentEvent" ADD CONSTRAINT "paymentEvent_outcome_check"
    CHECK ("outcome" IN ('applied', 'ignored', 'review'));
CREATE TRIGGER "paymentEvent_immutable" BEFORE UPDATE OR DELETE ON "paymentEvent"
    FOR EACH ROW EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "paymentEvent_no_truncate" BEFORE TRUNCATE ON "paymentEvent"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- ============================================================================================
-- Partie 3 : réglages de départ et îles existantes
-- ============================================================================================

-- Plafonds PROVISOIRES du niveau KYC 1, par opération, en plus petite unité (point ouvert 6).
INSERT INTO "setting" ("key", "value", "note") VALUES
    ('payments.depositExpiryMinutes', '30', 'Délai pour valider un dépôt sur le téléphone'),
    ('payments.limits', '{
        "CDF": {"minDeposit": "1000", "maxDeposit": "1000000", "minWithdrawal": "1000", "maxWithdrawal": "1000000"},
        "XOF": {"minDeposit": "500", "maxDeposit": "300000", "minWithdrawal": "500", "maxWithdrawal": "300000"},
        "XAF": {"minDeposit": "500", "maxDeposit": "300000", "minWithdrawal": "500", "maxWithdrawal": "300000"},
        "USD": {"minDeposit": "100", "maxDeposit": "50000", "minWithdrawal": "100", "maxWithdrawal": "50000"}
    }', 'Plafonds par opération du niveau KYC 1 : PROVISOIRES, à confirmer (point ouvert 6)');

-- Une île pour chaque joueur qui a déjà fait son premier réglage.
INSERT INTO "island" ("userId", "currencyCode", "seed", "updatedAt")
SELECT "userId", "currencyCode", floor(random() * 2147483647)::int, CURRENT_TIMESTAMP FROM "playerProfile"
ON CONFLICT DO NOTHING;
