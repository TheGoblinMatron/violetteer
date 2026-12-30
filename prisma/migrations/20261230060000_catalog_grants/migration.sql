-- Additive only. Membership, roles and existing sessions never imply a grant.
CREATE TABLE "CatalogGrant" (
    "id" SERIAL PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grantedBy" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    CHECK ("startsAt" < "expiresAt")
);

CREATE INDEX "CatalogGrant_userId_expiresAt_idx" ON "CatalogGrant"("userId", "expiresAt");
