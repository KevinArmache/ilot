-- CreateEnum
CREATE TYPE "LeaderboardConsentAction" AS ENUM ('GRANTED', 'REVOKED');

-- AlterTable
ALTER TABLE "playerProfile" ADD COLUMN     "cityId" TEXT,
ADD COLUMN     "leaderboardPublic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "leaderboardShowCity" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pseudonym" TEXT,
ADD COLUMN     "pseudonymKey" TEXT;

-- Profils existants : pseudonyme provisoire tiré de l'identifiant (lettres seulement), modifiable.
UPDATE "playerProfile" SET "pseudonym" = 'Ilot-' || translate(substr(md5("userId"), 1, 10), '0123456789', 'ghijklmnop');
UPDATE "playerProfile" SET "pseudonymKey" = lower("pseudonym");
ALTER TABLE "playerProfile" ALTER COLUMN "pseudonym" SET NOT NULL, ALTER COLUMN "pseudonymKey" SET NOT NULL;

-- CreateTable
CREATE TABLE "city" (
    "id" TEXT NOT NULL,
    "countryCode" CHAR(2) NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "city_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leaderboardConsent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" "LeaderboardConsentAction" NOT NULL,
    "showCity" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leaderboardConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leaderboardExclusion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "liftedAt" TIMESTAMP(3),
    "liftedById" TEXT,

    CONSTRAINT "leaderboardExclusion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "islandRecordEvent" (
    "id" BIGSERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "currencyCode" CHAR(3) NOT NULL,
    "oldRecord" BIGINT NOT NULL,
    "newRecord" BIGINT NOT NULL,
    "smallCrossed" BIGINT NOT NULL,
    "bigAfter" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "islandRecordEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "friendship" (
    "userAId" TEXT NOT NULL,
    "userBId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friendship_pkey" PRIMARY KEY ("userAId","userBId")
);

-- CreateTable
CREATE TABLE "friendInvite" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedById" TEXT,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friendInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "city_countryCode_name_key" ON "city"("countryCode", "name");

-- CreateIndex
CREATE INDEX "leaderboardConsent_userId_createdAt_idx" ON "leaderboardConsent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "leaderboardExclusion_userId_idx" ON "leaderboardExclusion"("userId");

-- CreateIndex
CREATE INDEX "islandRecordEvent_userId_createdAt_idx" ON "islandRecordEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "islandRecordEvent_createdAt_idx" ON "islandRecordEvent"("createdAt");

-- CreateIndex
CREATE INDEX "friendship_userBId_idx" ON "friendship"("userBId");

-- CreateIndex
CREATE UNIQUE INDEX "friendInvite_tokenHash_key" ON "friendInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "friendInvite_userId_createdAt_idx" ON "friendInvite"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "playerProfile_pseudonymKey_key" ON "playerProfile"("pseudonymKey");

-- CreateIndex
CREATE INDEX "playerProfile_cityId_idx" ON "playerProfile"("cityId");

-- AddForeignKey
ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "city"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "city" ADD CONSTRAINT "city_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "country"("code") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "leaderboardConsent" ADD CONSTRAINT "leaderboardConsent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "leaderboardExclusion" ADD CONSTRAINT "leaderboardExclusion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "islandRecordEvent" ADD CONSTRAINT "islandRecordEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "island"("userId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "friendship" ADD CONSTRAINT "friendship_userAId_fkey" FOREIGN KEY ("userAId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "friendship" ADD CONSTRAINT "friendship_userBId_fkey" FOREIGN KEY ("userBId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "friendInvite" ADD CONSTRAINT "friendInvite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "friendInvite" ADD CONSTRAINT "friendInvite_usedById_fkey" FOREIGN KEY ("usedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE RESTRICT;


-- ============================================================================================
-- Partie 2 : garde-fous (classements, section 3.6 et D14)
-- ============================================================================================

-- Pseudonyme : lettres (accents courants compris), chiffres, tiret et soulignement, 3 à 24 signes,
-- jamais 5 chiffres de suite (un numéro de téléphone ne passe pas). La clé est le pseudonyme en
-- minuscules et sans accents : deux joueurs n'ont jamais des pseudonymes qui se confondent.
CREATE FUNCTION "ilot_pseudonym_key"(pseudonym text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT lower(translate(pseudonym,
        'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖòóôõöÙÚÛÜùúûüÝýÿ',
        'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOoooooUUUUuuuuYyy'))
$$;

ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_pseudonym_check" CHECK (
    "pseudonym" ~ '^[A-Za-z0-9_ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖòóôõöÙÚÛÜùúûüÝýÿ-]{3,24}$'
    AND "pseudonym" !~ '[0-9]{5}'
    AND "pseudonymKey" = "ilot_pseudonym_key"("pseudonym")
);
-- La ville n'est affichée qu'avec l'accord.
ALTER TABLE "playerProfile" ADD CONSTRAINT "playerProfile_showCity_check"
    CHECK (NOT "leaderboardShowCity" OR "leaderboardPublic");

-- Accord : personne n'apparaît dans un classement public sans l'avoir donné lui-même.
-- Les deux colonnes ne changent que par une ligne de leaderboardConsent (trigger plus bas) ;
-- un profil naît toujours sans accord. La ville choisie appartient au pays du profil.
CREATE FUNCTION "ilot_profile_leaderboard_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF pg_trigger_depth() = 1 AND (
        (TG_OP = 'INSERT' AND (NEW."leaderboardPublic" OR NEW."leaderboardShowCity"))
        OR (TG_OP = 'UPDATE' AND (NEW."leaderboardPublic", NEW."leaderboardShowCity")
            IS DISTINCT FROM (OLD."leaderboardPublic", OLD."leaderboardShowCity"))
    ) THEN
        RAISE EXCEPTION 'ilot: leaderboard consent changes only through leaderboardConsent'
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."cityId" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "city" WHERE "id" = NEW."cityId" AND "countryCode" = NEW."countryCode"
    ) THEN
        RAISE EXCEPTION 'ilot: city % is not in country %', NEW."cityId", NEW."countryCode"
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "playerProfile_leaderboard_guard" BEFORE INSERT OR UPDATE ON "playerProfile"
    FOR EACH ROW EXECUTE FUNCTION "ilot_profile_leaderboard_guard"();

-- Historique des accords : on ajoute une ligne, on n'en modifie ni n'en efface jamais.
ALTER TABLE "leaderboardConsent" ADD CONSTRAINT "leaderboardConsent_showCity_check"
    CHECK ("action" = 'GRANTED' OR NOT "showCity");

CREATE FUNCTION "ilot_leaderboard_consent_apply"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "playerProfile"
       SET "leaderboardPublic" = (NEW."action" = 'GRANTED'),
           "leaderboardShowCity" = (NEW."action" = 'GRANTED' AND NEW."showCity"),
           "updatedAt" = "ilot_utc_now"()
     WHERE "userId" = NEW."userId";
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ilot: leaderboard consent needs a player profile' USING ERRCODE = 'foreign_key_violation';
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER "leaderboardConsent_apply" AFTER INSERT ON "leaderboardConsent"
    FOR EACH ROW EXECUTE FUNCTION "ilot_leaderboard_consent_apply"();
CREATE TRIGGER "leaderboardConsent_immutable" BEFORE UPDATE OR DELETE ON "leaderboardConsent"
    FOR EACH ROW EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "leaderboardConsent_no_truncate" BEFORE TRUNCATE ON "leaderboardConsent"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- Exclusion par un administrateur : motif obligatoire ; seule la levée s'ajoute ensuite.
ALTER TABLE "leaderboardExclusion" ADD CONSTRAINT "leaderboardExclusion_reason_check"
    CHECK (char_length(btrim("reason")) BETWEEN 3 AND 500);
ALTER TABLE "leaderboardExclusion" ADD CONSTRAINT "leaderboardExclusion_lift_check"
    CHECK (("liftedAt" IS NULL) = ("liftedById" IS NULL) AND ("liftedAt" IS NULL OR "liftedAt" >= "createdAt"));

CREATE FUNCTION "ilot_leaderboard_exclusion_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'ilot: leaderboard exclusions are never deleted' USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD."liftedAt" IS NOT NULL
       OR (NEW."id", NEW."userId", NEW."reason", NEW."createdById", NEW."createdAt")
          IS DISTINCT FROM (OLD."id", OLD."userId", OLD."reason", OLD."createdById", OLD."createdAt") THEN
        RAISE EXCEPTION 'ilot: a leaderboard exclusion can only be lifted, once' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "leaderboardExclusion_guard" BEFORE UPDATE OR DELETE ON "leaderboardExclusion"
    FOR EACH ROW EXECUTE FUNCTION "ilot_leaderboard_exclusion_guard"();
CREATE TRIGGER "leaderboardExclusion_no_truncate" BEFORE TRUNCATE ON "leaderboardExclusion"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- Événements de record : écrits par la base à chaque hausse du record d'une île, jamais par le
-- code. Le classement du mois compte les petits paliers franchis ; les plus grands îlots, la
-- date où le niveau a été atteint (égalité : le premier arrivé passe devant).
ALTER TABLE "islandRecordEvent" ADD CONSTRAINT "islandRecordEvent_values_check"
    CHECK ("oldRecord" >= 0 AND "newRecord" > "oldRecord" AND "smallCrossed" >= 0 AND "bigAfter" >= 0);

-- Îles déjà là : un événement de départ (0 → record).
INSERT INTO "islandRecordEvent" ("userId", "currencyCode", "oldRecord", "newRecord", "smallCrossed", "bigAfter", "createdAt")
SELECT i."userId", i."currencyCode", 0, i."record", i."record" / c."smallMilestone", i."record" / c."bigMilestone", i."updatedAt"
FROM "island" i JOIN "currency" c ON c."code" = i."currencyCode"
WHERE i."record" > 0;

CREATE FUNCTION "ilot_island_record_event"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    previous bigint := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD."record" END;
    small bigint;
    big bigint;
BEGIN
    IF NEW."record" > previous THEN
        SELECT "smallMilestone", "bigMilestone" INTO small, big FROM "currency" WHERE "code" = NEW."currencyCode";
        INSERT INTO "islandRecordEvent"
            ("userId", "currencyCode", "oldRecord", "newRecord", "smallCrossed", "bigAfter", "createdAt")
        VALUES (NEW."userId", NEW."currencyCode", previous, NEW."record",
                NEW."record" / small - previous / small, NEW."record" / big, "ilot_utc_now"());
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER "island_record_event" AFTER INSERT OR UPDATE OF "record" ON "island"
    FOR EACH ROW EXECUTE FUNCTION "ilot_island_record_event"();

CREATE FUNCTION "ilot_island_record_event_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF pg_trigger_depth() = 1 THEN
        RAISE EXCEPTION 'ilot: record events are written by the island trigger only'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "islandRecordEvent_insert_guard" BEFORE INSERT ON "islandRecordEvent"
    FOR EACH ROW EXECUTE FUNCTION "ilot_island_record_event_guard"();
CREATE TRIGGER "islandRecordEvent_immutable" BEFORE UPDATE OR DELETE ON "islandRecordEvent"
    FOR EACH ROW EXECUTE FUNCTION "ilot_forbid_change"();
CREATE TRIGGER "islandRecordEvent_no_truncate" BEFORE TRUNCATE ON "islandRecordEvent"
    FOR EACH STATEMENT EXECUTE FUNCTION "ilot_forbid_change"();

-- Série de régularité : elle se compte sur la date de réussite des dépôts. Un dépôt réussi a
-- toujours une date, qui ne change plus ensuite (une expiration suivie d'une confirmation
-- tardive la remplace une fois, au passage à SUCCEEDED).
ALTER TABLE "payment" ADD CONSTRAINT "payment_completed_check"
    CHECK ("status" NOT IN ('SUCCEEDED', 'FAILED', 'EXPIRED', 'REVERSED') OR "completedAt" IS NOT NULL);

CREATE FUNCTION "ilot_payment_completed_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."status" IN ('SUCCEEDED', 'REVERSED') AND NEW."completedAt" IS DISTINCT FROM OLD."completedAt" THEN
        RAISE EXCEPTION 'ilot: payment completedAt is fixed once the payment succeeded'
            USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "payment_completed_guard" BEFORE UPDATE ON "payment"
    FOR EACH ROW EXECUTE FUNCTION "ilot_payment_completed_guard"();

-- Amis : une paire n'est enregistrée qu'une fois, dans l'ordre des identifiants.
ALTER TABLE "friendship" ADD CONSTRAINT "friendship_order_check" CHECK ("userAId" < "userBId");
ALTER TABLE "friendInvite" ADD CONSTRAINT "friendInvite_hash_check" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "friendInvite" ADD CONSTRAINT "friendInvite_use_check" CHECK (
    ("usedAt" IS NULL OR "usedAt" >= "createdAt") AND ("usedById" IS NULL OR "usedAt" IS NOT NULL)
    AND ("usedById" IS NULL OR "usedById" <> "userId") AND "expiresAt" > "createdAt"
);

-- Un lien ne sert qu'une fois : seuls usedById et usedAt se remplissent, une seule fois.
CREATE FUNCTION "ilot_friend_invite_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."usedAt" IS NOT NULL AND NEW."usedAt" IS DISTINCT FROM OLD."usedAt" THEN
        RAISE EXCEPTION 'ilot: a friend invite is used only once' USING ERRCODE = 'restrict_violation';
    END IF;
    IF (NEW."id", NEW."tokenHash", NEW."userId", NEW."expiresAt", NEW."createdAt")
       IS DISTINCT FROM (OLD."id", OLD."tokenHash", OLD."userId", OLD."expiresAt", OLD."createdAt") THEN
        RAISE EXCEPTION 'ilot: a friend invite is fixed at creation' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "friendInvite_guard" BEFORE UPDATE ON "friendInvite"
    FOR EACH ROW EXECUTE FUNCTION "ilot_friend_invite_guard"();

ALTER TABLE "city" ADD CONSTRAINT "city_id_check" CHECK ("id" ~ '^[A-Z]{2}-[a-z0-9-]{2,40}$' AND left("id", 2) = "countryCode");
ALTER TABLE "city" ADD CONSTRAINT "city_name_check" CHECK (char_length(btrim("name")) BETWEEN 2 AND 60);


-- ============================================================================================
-- Partie 3 : villes et réglages de départ
-- ============================================================================================

INSERT INTO "city" ("id", "countryCode", "name", "sortOrder") VALUES
    ('CD-kinshasa', 'CD', 'Kinshasa', 1), ('CD-lubumbashi', 'CD', 'Lubumbashi', 2),
    ('CD-mbuji-mayi', 'CD', 'Mbuji-Mayi', 3), ('CD-kisangani', 'CD', 'Kisangani', 4),
    ('CD-kananga', 'CD', 'Kananga', 5), ('CD-goma', 'CD', 'Goma', 6), ('CD-bukavu', 'CD', 'Bukavu', 7),
    ('CD-kolwezi', 'CD', 'Kolwezi', 8), ('CD-likasi', 'CD', 'Likasi', 9), ('CD-matadi', 'CD', 'Matadi', 10),
    ('CD-tshikapa', 'CD', 'Tshikapa', 11), ('CD-mbandaka', 'CD', 'Mbandaka', 12), ('CD-kikwit', 'CD', 'Kikwit', 13),
    ('CD-uvira', 'CD', 'Uvira', 14), ('CD-butembo', 'CD', 'Butembo', 15), ('CD-bunia', 'CD', 'Bunia', 16),
    ('CD-kindu', 'CD', 'Kindu', 17), ('CD-boma', 'CD', 'Boma', 18),
    ('CI-abidjan', 'CI', 'Abidjan', 1), ('CI-bouake', 'CI', 'Bouaké', 2), ('CI-yamoussoukro', 'CI', 'Yamoussoukro', 3),
    ('CI-daloa', 'CI', 'Daloa', 4), ('CI-san-pedro', 'CI', 'San-Pédro', 5), ('CI-korhogo', 'CI', 'Korhogo', 6),
    ('CI-man', 'CI', 'Man', 7),
    ('SN-dakar', 'SN', 'Dakar', 1), ('SN-touba', 'SN', 'Touba', 2), ('SN-thies', 'SN', 'Thiès', 3),
    ('SN-saint-louis', 'SN', 'Saint-Louis', 4), ('SN-kaolack', 'SN', 'Kaolack', 5), ('SN-ziguinchor', 'SN', 'Ziguinchor', 6),
    ('SN-mbour', 'SN', 'Mbour', 7),
    ('BJ-cotonou', 'BJ', 'Cotonou', 1), ('BJ-porto-novo', 'BJ', 'Porto-Novo', 2), ('BJ-abomey-calavi', 'BJ', 'Abomey-Calavi', 3),
    ('BJ-parakou', 'BJ', 'Parakou', 4), ('BJ-djougou', 'BJ', 'Djougou', 5), ('BJ-bohicon', 'BJ', 'Bohicon', 6),
    ('TG-lome', 'TG', 'Lomé', 1), ('TG-sokode', 'TG', 'Sokodé', 2), ('TG-kara', 'TG', 'Kara', 3),
    ('TG-kpalime', 'TG', 'Kpalimé', 4), ('TG-atakpame', 'TG', 'Atakpamé', 5),
    ('BF-ouagadougou', 'BF', 'Ouagadougou', 1), ('BF-bobo-dioulasso', 'BF', 'Bobo-Dioulasso', 2),
    ('BF-koudougou', 'BF', 'Koudougou', 3), ('BF-ouahigouya', 'BF', 'Ouahigouya', 4), ('BF-banfora', 'BF', 'Banfora', 5),
    ('ML-bamako', 'ML', 'Bamako', 1), ('ML-sikasso', 'ML', 'Sikasso', 2), ('ML-segou', 'ML', 'Ségou', 3),
    ('ML-mopti', 'ML', 'Mopti', 4), ('ML-kayes', 'ML', 'Kayes', 5), ('ML-koutiala', 'ML', 'Koutiala', 6),
    ('NE-niamey', 'NE', 'Niamey', 1), ('NE-zinder', 'NE', 'Zinder', 2), ('NE-maradi', 'NE', 'Maradi', 3),
    ('NE-agadez', 'NE', 'Agadez', 4), ('NE-tahoua', 'NE', 'Tahoua', 5), ('NE-dosso', 'NE', 'Dosso', 6),
    ('CM-douala', 'CM', 'Douala', 1), ('CM-yaounde', 'CM', 'Yaoundé', 2), ('CM-garoua', 'CM', 'Garoua', 3),
    ('CM-bamenda', 'CM', 'Bamenda', 4), ('CM-bafoussam', 'CM', 'Bafoussam', 5), ('CM-maroua', 'CM', 'Maroua', 6),
    ('CM-ngaoundere', 'CM', 'Ngaoundéré', 7), ('CM-kribi', 'CM', 'Kribi', 8),
    ('GA-libreville', 'GA', 'Libreville', 1), ('GA-port-gentil', 'GA', 'Port-Gentil', 2),
    ('GA-franceville', 'GA', 'Franceville', 3), ('GA-oyem', 'GA', 'Oyem', 4), ('GA-moanda', 'GA', 'Moanda', 5),
    ('CG-brazzaville', 'CG', 'Brazzaville', 1), ('CG-pointe-noire', 'CG', 'Pointe-Noire', 2),
    ('CG-dolisie', 'CG', 'Dolisie', 3), ('CG-nkayi', 'CG', 'Nkayi', 4), ('CG-ouesso', 'CG', 'Ouesso', 5);

INSERT INTO "setting" ("key", "value", "note") VALUES
    ('leaderboards.streakMinDeposit', '{"CDF": "1000", "XOF": "300", "XAF": "300", "USD": "100"}',
     'Dépôt minimum (plus petite unité) pour compter une semaine de la série de régularité (section 3.6). XOF, XAF : proposition à valider'),
    ('leaderboards.blockedWords',
     '["admin", "administrateur", "moderateur", "support", "staff", "ilot", "merde", "putain", "pute", "connard", "salope", "encule", "nique", "batard", "fuck", "shit", "bitch", "nazi", "hitler", "ndumba", "zoba", "porn", "sexe"]',
     'Mots refusés dans les pseudonymes (en minuscules, sans accents)'),
    ('friends.maxFriends', '200', 'Nombre maximum d''amis par joueur'),
    ('friends.inviteHours', '168', 'Durée de validité d''un lien d''ami, en heures');
