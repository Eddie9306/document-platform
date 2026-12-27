-- CreateTable
CREATE TABLE "AccountMfa" (
    "userId" UUID NOT NULL,
    "encryptedSeed" TEXT NOT NULL,
    "enabledAt" TIMESTAMP(3),
    "setupSession" CHAR(64),
    "setupExpiresAt" TIMESTAMP(3),
    "lastStep" INTEGER,
    "recoveryDigests" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "challengeDigest" CHAR(64),
    "challengeExpiresAt" TIMESTAMP(3),
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AccountMfa_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountMfa_challengeDigest_key" ON "AccountMfa"("challengeDigest");

-- AddForeignKey
ALTER TABLE "AccountMfa" ADD CONSTRAINT "AccountMfa_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

