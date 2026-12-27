ALTER TABLE "User" ADD COLUMN "resetDigest" CHAR(64),
                   ADD COLUMN "resetIssuedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "User_resetDigest_key" ON "User"("resetDigest");
