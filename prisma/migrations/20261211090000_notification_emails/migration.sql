-- Notifications envoyées aussi par e-mail (dépôts, retraits, coffre-fort), à côté des
-- appareils : un état d'envoi à part, réservé et repris comme celui des notifications push.
ALTER TABLE "notification"
  ADD COLUMN "emailStatus" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "emailAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "emailClaimedAt" TIMESTAMP(3),
  ADD COLUMN "emailSentAt" TIMESTAMP(3),
  ADD COLUMN "emailError" TEXT;

-- Les notifications déjà écrites ne partent pas par e-mail : seulement les nouvelles.
UPDATE "notification" SET "emailStatus" = 'SKIPPED';

ALTER TABLE "notification" ADD CONSTRAINT "notification_email_attempts_check" CHECK ("emailAttempts" >= 0);

CREATE INDEX "notification_emailStatus_createdAt_idx" ON "notification"("emailStatus", "createdAt");
