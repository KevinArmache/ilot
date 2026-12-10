-- Îlot est ouvert dès le déploiement (décision du porteur, 2026-12-10) : tous les pays où au
-- moins un opérateur mobile money accepte les dépôts (21 pays au 2026-12-10). Le Nigeria, qui
-- n'a que le virement bancaire, reste fermé ; la garde ilot_country_open_guard refuse toujours
-- d'ouvrir un pays sans opérateur.
-- Une ligne d'audit par pays ouvert, comme une ouverture depuis /admin/countries.
WITH opened AS (
    UPDATE "country" AS c
    SET "isOpen" = true, "updatedAt" = CURRENT_TIMESTAMP
    WHERE NOT c."isOpen"
      AND EXISTS (
          SELECT 1 FROM "paymentNetwork" AS n WHERE n."countryCode" = c."code" AND n."payinAvailable"
      )
    RETURNING c."code"
)
INSERT INTO "auditLog" ("action", "targetType", "targetId", "data")
SELECT 'country.opened', 'country', "code", '{"source": "migration 20261210060000_open_countries"}'::jsonb
FROM opened;
