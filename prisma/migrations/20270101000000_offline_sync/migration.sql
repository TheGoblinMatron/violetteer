-- Permanent sync identities coexist with the prototype route IDs.
ALTER TABLE "Plant" ADD COLUMN "publicId" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "Plant_publicId_key" ON "Plant"("publicId");
ALTER TABLE "PlantPhoto" ADD COLUMN "publicId" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "PlantPhoto_publicId_key" ON "PlantPhoto"("publicId");
ALTER TABLE "List" ADD COLUMN "publicId" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "List_publicId_key" ON "List"("publicId");
ALTER TABLE "UserPlant" ADD COLUMN "publicId" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "UserPlant_publicId_key" ON "UserPlant"("publicId");
ALTER TABLE "ListPlant" ADD COLUMN "publicId" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "ListPlant_publicId_key" ON "ListPlant"("publicId");

CREATE TABLE "SyncRevision" ("id" INTEGER PRIMARY KEY, "revision" UUID NOT NULL);
INSERT INTO "SyncRevision" VALUES (1, gen_random_uuid());

-- Statement triggers include bulk imports, withdrawals and relationship changes.
CREATE FUNCTION invalidate_catalog_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "SyncRevision" SET revision = gen_random_uuid() WHERE id = 1;
  RETURN NULL;
END;
$$;
DO $$
DECLARE rel text;
BEGIN
  FOREACH rel IN ARRAY ARRAY['Plant','PlantPhoto','Tag','PlantTag','GrowerNameReview'] LOOP
    EXECUTE format('CREATE TRIGGER invalidate_sync AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION invalidate_catalog_sync()', rel);
  END LOOP;
END;
$$;
