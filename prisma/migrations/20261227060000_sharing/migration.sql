-- CreateTable
CREATE TABLE "ShareLink" (
    "id" UUID NOT NULL,
    "token" CHAR(64) NOT NULL,
    "documentId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "requireEmail" BOOLEAN NOT NULL,
    "passwordHash" TEXT,
    "expires" DATE,
    "allowDownload" BOOLEAN NOT NULL,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShareLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ViewerGrant" (
    "digest" CHAR(64) NOT NULL,
    "linkId" UUID,
    "revision" INTEGER NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ViewerGrant_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "ViewerSession" (
    "id" UUID NOT NULL,
    "grantDigest" CHAR(64) NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ViewerSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShareLink_token_key" ON "ShareLink"("token");

-- CreateIndex
CREATE INDEX "ShareLink_documentId_idx" ON "ShareLink"("documentId");

-- CreateIndex
CREATE INDEX "ViewerGrant_expiresAt_idx" ON "ViewerGrant"("expiresAt");

-- CreateIndex
CREATE INDEX "ViewerGrant_linkId_idx" ON "ViewerGrant"("linkId");

-- CreateIndex
CREATE INDEX "ViewerSession_grantDigest_startedAt_idx" ON "ViewerSession"("grantDigest", "startedAt");

-- AddForeignKey
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ViewerGrant" ADD CONSTRAINT "ViewerGrant_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "ShareLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ViewerSession" ADD CONSTRAINT "ViewerSession_grantDigest_fkey" FOREIGN KEY ("grantDigest") REFERENCES "ViewerGrant"("digest") ON DELETE CASCADE ON UPDATE CASCADE;

