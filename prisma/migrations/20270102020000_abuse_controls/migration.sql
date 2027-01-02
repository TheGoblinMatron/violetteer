ALTER TABLE "User" ADD COLUMN "suspendedAt" TIMESTAMP(3),
  ADD COLUMN "reviewSubmissions" TIMESTAMP(3)[] NOT NULL DEFAULT '{}';

-- Include recent reviews when upgrading. Deleting a review cannot refund its slot.
UPDATE "User" u SET "reviewSubmissions" = recent.times
FROM (SELECT "userId", array_agg("createdAt") AS times FROM "Review"
      WHERE "createdAt" > CURRENT_TIMESTAMP - INTERVAL '24 hours' GROUP BY "userId") recent
WHERE recent."userId" = u.id;

CREATE TABLE "RegistrationPolicy" (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  paused BOOLEAN NOT NULL DEFAULT false,
  revision INTEGER NOT NULL DEFAULT 0
);
INSERT INTO "RegistrationPolicy" (id) VALUES (1);
CREATE TABLE "AccessChange" (
  id SERIAL PRIMARY KEY, "actorId" TEXT NOT NULL, "targetId" TEXT,
  action TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "MailAttempt" (
  id SERIAL PRIMARY KEY, recipient TEXT NOT NULL, kind TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "MailAttempt_createdAt_idx" ON "MailAttempt" ("createdAt");

-- Serialize new sessions with suspension. A login that races the session
-- deletion must either finish before deletion or observe the suspension.
CREATE FUNCTION check_session_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "User" WHERE id = NEW."userId" AND "suspendedAt" IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account unavailable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_session_account BEFORE INSERT ON "Session"
FOR EACH ROW EXECUTE FUNCTION check_session_account();
