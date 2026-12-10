-- Îlot · J6 : éléments posés sur l'île.
-- Partie 1 : généré par `prisma migrate diff` depuis le schéma J5.
-- Partie 2 : contrôles écrits à la main.
-- Partie 3 : réglage de départ.

-- ============================================================================================
-- Partie 1 : tables
-- ============================================================================================
-- CreateEnum
CREATE TYPE "PlacedItemSource" AS ENUM ('MILESTONE', 'SHOP');

-- CreateTable
CREATE TABLE "placedItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" "PlacedItemSource" NOT NULL DEFAULT 'MILESTONE',
    "x" INTEGER NOT NULL,
    "z" INTEGER NOT NULL,
    "rotation" SMALLINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "placedItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "placedItem_userId_source_idx" ON "placedItem"("userId", "source");

-- CreateIndex
CREATE UNIQUE INDEX "placedItem_userId_x_z_key" ON "placedItem"("userId", "x", "z");

-- AddForeignKey
ALTER TABLE "placedItem" ADD CONSTRAINT "placedItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "island"("userId") ON DELETE CASCADE ON UPDATE RESTRICT;



-- ============================================================================================
-- Partie 2 : contrôles
-- ============================================================================================

ALTER TABLE "placedItem" ADD CONSTRAINT "placedItem_kind_check" CHECK ("kind" ~ '^[a-z][a-z0-9_]{1,31}$');
ALTER TABLE "placedItem" ADD CONSTRAINT "placedItem_rotation_check" CHECK ("rotation" BETWEEN 0 AND 3);
ALTER TABLE "placedItem" ADD CONSTRAINT "placedItem_cell_check"
    CHECK ("x" BETWEEN -2000 AND 2000 AND "z" BETWEEN -2000 AND 2000);
-- Maison (les 3 × 3 cases du centre) et coffre-fort (case 2, 0) : jamais d'élément.
ALTER TABLE "placedItem" ADD CONSTRAINT "placedItem_reserved_check"
    CHECK (NOT ("x" BETWEEN -1 AND 1 AND "z" BETWEEN -1 AND 1) AND NOT ("x" = 2 AND "z" = 0));

-- Éléments gratuits : jamais plus que floor(record / petit palier de la monnaie de l'île).
-- La ligne de l'île est verrouillée : deux poses simultanées ne dépassent pas la limite.
-- Les éléments de la boutique arrivent avec leur achat (J7) : refusés d'ici là.
CREATE FUNCTION "ilot_placed_item_insert_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    earned numeric;
    placed bigint;
BEGIN
    IF NEW."source" <> 'MILESTONE' THEN
        RAISE EXCEPTION 'placedItem: only milestone items can be placed' USING ERRCODE = 'check_violation';
    END IF;
    SELECT floor(i."record"::numeric / c."smallMilestone"::numeric) INTO earned
    FROM "island" i JOIN "currency" c ON c."code" = i."currencyCode"
    WHERE i."userId" = NEW."userId"
    FOR UPDATE OF i;
    SELECT count(*) INTO placed FROM "placedItem" WHERE "userId" = NEW."userId" AND "source" = 'MILESTONE';
    IF earned IS NULL OR placed + 1 > earned THEN
        RAISE EXCEPTION 'placedItem: no milestone item left to place' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER "placedItem_insert_guard" BEFORE INSERT ON "placedItem"
    FOR EACH ROW EXECUTE FUNCTION "ilot_placed_item_insert_guard"();

-- Un élément posé change de case ou de sens, jamais de propriétaire, de sorte ni d'origine.
CREATE FUNCTION "ilot_placed_item_update_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."id" <> OLD."id" OR NEW."userId" <> OLD."userId" OR NEW."kind" <> OLD."kind"
        OR NEW."source" <> OLD."source" OR NEW."createdAt" <> OLD."createdAt" THEN
        RAISE EXCEPTION 'placedItem: only the cell and the rotation can change' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER "placedItem_update_guard" BEFORE UPDATE ON "placedItem"
    FOR EACH ROW EXECUTE FUNCTION "ilot_placed_item_update_guard"();



-- ============================================================================================
-- Partie 3 : réglage de départ (modifiable dans le panel, avec historique)
-- ============================================================================================

INSERT INTO "setting" ("key", "value", "note") VALUES
    ('island.freeItems', '["palm", "tree", "bush", "cottage", "lamp", "pirogue", "pontoon", "path", "flowers"]',
     'Éléments gratuits des petits paliers (section 3.3)');
