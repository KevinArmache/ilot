-- Position de change (comptes en dollars payés en monnaie locale). Seule dans sa migration :
-- PostgreSQL n'accepte une nouvelle valeur d'enum qu'une fois la transaction validée.
ALTER TYPE "LedgerAccountKind" ADD VALUE 'FX_POSITION';
