-- AlterTable
ALTER TABLE "ShareLink" ADD COLUMN     "allowedEmails" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "ViewerGrant" ADD COLUMN     "verifiedEmail" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "AnalyticsVisit" ADD COLUMN     "verifiedEmail" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ViewerChallenge" (
    "linkId" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "revision" INTEGER NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ViewerChallenge_pkey" PRIMARY KEY ("linkId","email")
);

-- CreateIndex
CREATE UNIQUE INDEX "ViewerChallenge_digest_key" ON "ViewerChallenge"("digest");

-- CreateIndex
CREATE INDEX "ViewerChallenge_expiresAt_idx" ON "ViewerChallenge"("expiresAt");

-- AddForeignKey
ALTER TABLE "ViewerChallenge" ADD CONSTRAINT "ViewerChallenge_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "ShareLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
