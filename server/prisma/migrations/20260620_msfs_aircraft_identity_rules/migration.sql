ALTER TABLE "aircraft_models"
  ADD COLUMN IF NOT EXISTS "msfsAtcType" TEXT,
  ADD COLUMN IF NOT EXISTS "msfsAtcModel" TEXT,
  ADD COLUMN IF NOT EXISTS "msfsAliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "msfsTitlePatterns" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "aircraft_models" SET "msfsAliases" = ARRAY[]::TEXT[] WHERE "msfsAliases" IS NULL;
UPDATE "aircraft_models" SET "msfsTitlePatterns" = ARRAY[]::TEXT[] WHERE "msfsTitlePatterns" IS NULL;

ALTER TABLE "aircraft_models" ALTER COLUMN "msfsAliases" SET DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "aircraft_models" ALTER COLUMN "msfsAliases" SET NOT NULL;
ALTER TABLE "aircraft_models" ALTER COLUMN "msfsTitlePatterns" SET DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "aircraft_models" ALTER COLUMN "msfsTitlePatterns" SET NOT NULL;
