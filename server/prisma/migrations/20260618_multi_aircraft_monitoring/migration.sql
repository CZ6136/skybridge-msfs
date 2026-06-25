ALTER TABLE "aircraft_models"
  ADD COLUMN IF NOT EXISTS "msfsTitlePatterns" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "msfsAtcType" TEXT,
  ADD COLUMN IF NOT EXISTS "msfsAtcModel" TEXT,
  ADD COLUMN IF NOT EXISTS "simbriefAliases" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "flight_schedule_allowed_aircraft" (
  "id" TEXT NOT NULL,
  "scheduleId" TEXT NOT NULL,
  "aircraftModelId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "flight_schedule_allowed_aircraft_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "flight_schedule_allowed_aircraft_scheduleId_aircraftModelId_key"
  ON "flight_schedule_allowed_aircraft"("scheduleId", "aircraftModelId");
CREATE INDEX IF NOT EXISTS "flight_schedule_allowed_aircraft_aircraftModelId_idx"
  ON "flight_schedule_allowed_aircraft"("aircraftModelId");
ALTER TABLE "flight_schedule_allowed_aircraft"
  ADD CONSTRAINT "flight_schedule_allowed_aircraft_scheduleId_fkey"
  FOREIGN KEY ("scheduleId") REFERENCES "flight_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "flight_schedule_allowed_aircraft"
  ADD CONSTRAINT "flight_schedule_allowed_aircraft_aircraftModelId_fkey"
  FOREIGN KEY ("aircraftModelId") REFERENCES "aircraft_models"("id") ON DELETE CASCADE ON UPDATE CASCADE;
