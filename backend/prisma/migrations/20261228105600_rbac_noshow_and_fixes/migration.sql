-- Reconcile schema drift (Wing enum, UserRole RBAC, NO_SHOW status, Booking.wing, Booking.wasPromoted,
-- AmenityConfig operational hours, cascade rules, and composite indexes).

-- 1. Enums
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'Wing') THEN
    CREATE TYPE "Wing" AS ENUM ('A', 'B', 'C', 'D', 'E', 'F');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'UserRole') THEN
    CREATE TYPE "UserRole" AS ENUM ('RESIDENT', 'BOOKING_ADMIN', 'SUPER_ADMIN');
  END IF;
END
$$;

ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'NO_SHOW';

-- 2. AmenityUser: wing -> Wing, flatNumber -> INTEGER, role UserRole (migrating legacy isAdmin if present)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'AmenityUser' AND column_name = 'wing' AND udt_name <> 'Wing'
  ) THEN
    ALTER TABLE "AmenityUser" ALTER COLUMN "wing" TYPE "Wing" USING ("wing"::"Wing");
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'AmenityUser' AND column_name = 'flatNumber' AND data_type <> 'integer'
  ) THEN
    ALTER TABLE "AmenityUser" ALTER COLUMN "flatNumber" TYPE INTEGER USING ("flatNumber"::INTEGER);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'AmenityUser' AND column_name = 'role'
  ) THEN
    ALTER TABLE "AmenityUser" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'RESIDENT';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'AmenityUser' AND column_name = 'isAdmin'
  ) THEN
    UPDATE "AmenityUser" SET "role" = 'SUPER_ADMIN' WHERE "isAdmin" = true;
    ALTER TABLE "AmenityUser" DROP COLUMN "isAdmin";
  END IF;
END
$$;

-- 3. AmenityConfig: operationalStart / operationalEnd and cascade FK
ALTER TABLE "AmenityConfig"
  ADD COLUMN IF NOT EXISTS "operationalStart" TEXT NOT NULL DEFAULT '07:00',
  ADD COLUMN IF NOT EXISTS "operationalEnd" TEXT NOT NULL DEFAULT '21:00';

ALTER TABLE "AmenityConfig" DROP CONSTRAINT IF EXISTS "AmenityConfig_amenityId_fkey";
ALTER TABLE "AmenityConfig"
  ADD CONSTRAINT "AmenityConfig_amenityId_fkey"
  FOREIGN KEY ("amenityId") REFERENCES "Amenity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AmenityQuota" DROP CONSTRAINT IF EXISTS "AmenityQuota_amenityId_fkey";
ALTER TABLE "AmenityQuota"
  ADD CONSTRAINT "AmenityQuota_amenityId_fkey"
  FOREIGN KEY ("amenityId") REFERENCES "Amenity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AmenityBlockage" DROP CONSTRAINT IF EXISTS "AmenityBlockage_amenityId_fkey";
ALTER TABLE "AmenityBlockage"
  ADD CONSTRAINT "AmenityBlockage_amenityId_fkey"
  FOREIGN KEY ("amenityId") REFERENCES "Amenity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 4. Booking: flatNumber -> INTEGER, wing -> Wing (backfilled from AmenityUser), wasPromoted, no-show audit fields
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'Booking' AND column_name = 'flatNumber' AND data_type <> 'integer'
  ) THEN
    ALTER TABLE "Booking" ALTER COLUMN "flatNumber" TYPE INTEGER USING ("flatNumber"::INTEGER);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'Booking' AND column_name = 'wing'
  ) THEN
    ALTER TABLE "Booking" ADD COLUMN "wing" "Wing";
    UPDATE "Booking" b SET "wing" = u."wing" FROM "AmenityUser" u WHERE b."userId" = u."id";
    ALTER TABLE "Booking" ALTER COLUMN "wing" SET NOT NULL;
  END IF;
END
$$;

ALTER TABLE "Booking"
  ADD COLUMN IF NOT EXISTS "wasPromoted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "markedAsNoShowBy" TEXT,
  ADD COLUMN IF NOT EXISTS "noShowMarkedAt" TIMESTAMP(3);

ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS "Booking_userId_fkey";
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "AmenityUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS "Booking_amenityId_fkey";
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_amenityId_fkey"
  FOREIGN KEY ("amenityId") REFERENCES "Amenity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS "Booking_markedAsNoShowBy_fkey";
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_markedAsNoShowBy_fkey"
  FOREIGN KEY ("markedAsNoShowBy") REFERENCES "AmenityUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 5. Indexes for slot lookups, user history, and wing+flat quota checks
CREATE INDEX IF NOT EXISTS "Booking_amenityId_status_startTime_idx"
  ON "Booking"("amenityId", "status", "startTime");

CREATE INDEX IF NOT EXISTS "Booking_userId_startTime_idx"
  ON "Booking"("userId", "startTime");

CREATE INDEX IF NOT EXISTS "Booking_wing_flatNumber_amenityId_startTime_idx"
  ON "Booking"("wing", "flatNumber", "amenityId", "startTime");
