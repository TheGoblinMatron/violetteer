-- CreateEnum
CREATE TYPE "GrowerNameKind" AS ENUM ('cyrillic', 'english');

-- CreateTable
CREATE TABLE "GrowerNameReview" (
    "plantId" INTEGER NOT NULL,
    "kind" "GrowerNameKind" NOT NULL,
    "revision" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "reviewerId" TEXT,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GrowerNameReview_pkey" PRIMARY KEY ("plantId","kind","revision")
);

-- AddForeignKey
ALTER TABLE "GrowerNameReview" ADD CONSTRAINT "GrowerNameReview_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "Plant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrowerNameReview" ADD CONSTRAINT "GrowerNameReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

