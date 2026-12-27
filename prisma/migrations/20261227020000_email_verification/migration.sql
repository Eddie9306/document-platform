ALTER TABLE "User"
  ADD COLUMN "emailVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "verificationDigest" CHAR(64),
  ADD COLUMN "verificationIssuedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_verificationDigest_key" ON "User"("verificationDigest");
