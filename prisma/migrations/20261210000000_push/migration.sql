-- Îlot · J5 : abonnements Web Push, file des notifications, passages aux portes de la PWA.
-- Partie 1 : généré par `prisma migrate diff` depuis le schéma J4.
-- Partie 2 : contrôles écrits à la main.

-- ============================================================================================
-- Partie 1 : tables
-- ============================================================================================
-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "pushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSuccessAt" TIMESTAMP(3),
    "failures" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" BIGSERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "claimedAt" TIMESTAMP(3),
    "delivered" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gateEvent" (
    "id" BIGSERIAL NOT NULL,
    "deviceId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "os" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gateEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pushSubscription_endpoint_key" ON "pushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "pushSubscription_userId_idx" ON "pushSubscription"("userId");

-- CreateIndex
CREATE INDEX "notification_status_createdAt_idx" ON "notification"("status", "createdAt");

-- CreateIndex
CREATE INDEX "notification_userId_createdAt_idx" ON "notification"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "gateEvent_event_createdAt_idx" ON "gateEvent"("event", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "gateEvent_deviceId_event_key" ON "gateEvent"("deviceId", "event");

-- AddForeignKey
ALTER TABLE "pushSubscription" ADD CONSTRAINT "pushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE RESTRICT;



-- ============================================================================================
-- Partie 2 : contrôles
-- ============================================================================================

-- Un abonnement pointe vers un service d'envoi en https, avec ses deux clés.
ALTER TABLE "pushSubscription" ADD CONSTRAINT "pushSubscription_endpoint_check"
    CHECK ("endpoint" ~ '^https://' AND length("endpoint") <= 2048);
ALTER TABLE "pushSubscription" ADD CONSTRAINT "pushSubscription_keys_check"
    CHECK ("p256dh" ~ '^[A-Za-z0-9_-]{40,200}$' AND "auth" ~ '^[A-Za-z0-9_-]{10,100}$');
ALTER TABLE "pushSubscription" ADD CONSTRAINT "pushSubscription_failures_check" CHECK ("failures" >= 0);

ALTER TABLE "notification" ADD CONSTRAINT "notification_kind_check" CHECK ("kind" ~ '^[a-z]+(\.[a-z_]+)+$');
ALTER TABLE "notification" ADD CONSTRAINT "notification_counts_check" CHECK ("attempts" >= 0 AND "delivered" >= 0);

ALTER TABLE "gateEvent" ADD CONSTRAINT "gateEvent_event_check" CHECK ("event" IN (
    'install_shown', 'installed', 'notifications_shown', 'notifications_granted', 'notifications_denied'
));
ALTER TABLE "gateEvent" ADD CONSTRAINT "gateEvent_os_check" CHECK ("os" IN ('ios', 'android', 'desktop'));
ALTER TABLE "gateEvent" ADD CONSTRAINT "gateEvent_device_check" CHECK ("deviceId" ~ '^[0-9a-f-]{36}$');
