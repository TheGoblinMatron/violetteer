ALTER TABLE "User" ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "photoUploads" TIMESTAMP(3)[] NOT NULL DEFAULT '{}';
UPDATE "User" SET "verifiedAt" = "createdAt" WHERE "emailVerified";

CREATE FUNCTION record_verification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."emailVerified" AND (TG_OP = 'INSERT' OR NOT OLD."emailVerified") THEN
    NEW."verifiedAt" := CURRENT_TIMESTAMP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER record_verification BEFORE INSERT OR UPDATE OF "emailVerified" ON "User"
FOR EACH ROW EXECUTE FUNCTION record_verification();

-- Existing contributions retain their publication status. Measure legacy files separately.
ALTER TABLE "PlantPhoto" ADD COLUMN "storedBytes" INTEGER,
  ADD COLUMN "pending" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "PlantPhoto_source_userId_idx" ON "PlantPhoto" ("source", "userId");
