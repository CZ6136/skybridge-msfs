-- Remove the legacy DispatchStatus.RELEASED enum value.
-- Existing legacy rows are mapped to EXPIRED before the enum type is rebuilt.
-- The guards keep this migration safe if the database was already cleaned.

DO $$
BEGIN
  IF to_regclass('public.dispatches') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DispatchStatus') THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'DispatchStatus'
      AND e.enumlabel = 'RELEASED'
  ) THEN
    UPDATE "dispatches"
    SET "status" = 'EXPIRED'
    WHERE "status"::text = 'RELEASED';

    ALTER TABLE "dispatches" ALTER COLUMN "status" DROP DEFAULT;

    ALTER TYPE "DispatchStatus" RENAME TO "DispatchStatus_old";

    CREATE TYPE "DispatchStatus" AS ENUM (
      'DRAFT',
      'PUBLISHED',
      'BOOKED',
      'DISPATCHED',
      'ENROUTE',
      'LANDED',
      'SUBMITTED',
      'APPROVED',
      'REJECTED',
      'EXPIRED',
      'CANCELLED',
      'COMPLETED'
    );

    ALTER TABLE "dispatches"
      ALTER COLUMN "status" TYPE "DispatchStatus"
      USING "status"::text::"DispatchStatus";

    ALTER TABLE "dispatches" ALTER COLUMN "status" SET DEFAULT 'DRAFT';

    DROP TYPE "DispatchStatus_old";
  END IF;
END
$$;
