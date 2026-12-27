-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "lastOpenNoticeDay" DATE;

-- CreateTable
CREATE TABLE "AnalyticsVisit" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "linkId" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "pageCount" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnalyticsVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PageInterval" (
    "visitId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "page" INTEGER NOT NULL,
    "startMs" INTEGER NOT NULL,
    "endMs" INTEGER NOT NULL,
    "creditedMs" INTEGER NOT NULL,

    CONSTRAINT "PageInterval_pkey" PRIMARY KEY ("visitId","eventId")
);

-- CreateTable
CREATE TABLE "AnalyticsDownload" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "linkId" UUID NOT NULL,
    "visitId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalyticsDownload_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnalyticsVisit_workspaceId_startedAt_idx" ON "AnalyticsVisit"("workspaceId", "startedAt");

-- CreateIndex
CREATE INDEX "PageInterval_visitId_endMs_idx" ON "PageInterval"("visitId", "endMs");

-- CreateIndex
CREATE INDEX "AnalyticsDownload_workspaceId_createdAt_idx" ON "AnalyticsDownload"("workspaceId", "createdAt");

-- AddForeignKey
ALTER TABLE "AnalyticsVisit" ADD CONSTRAINT "AnalyticsVisit_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PageInterval" ADD CONSTRAINT "PageInterval_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "AnalyticsVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyticsDownload" ADD CONSTRAINT "AnalyticsDownload_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Preserve known session starts. Historical page times existed only in process memory.
INSERT INTO "AnalyticsVisit" ("id", "workspaceId", "documentId", "linkId", "email", "pageCount", "startedAt")
SELECT s."id", d."workspaceId", d."id", l."id", g."email", d."pages", s."startedAt"
FROM "ViewerSession" s
JOIN "ViewerGrant" g ON g."digest" = s."grantDigest"
JOIN "ShareLink" l ON g."linkId" = l."id"
JOIN "Document" d ON d."id" = l."documentId"
WHERE d."pages" IS NOT NULL;
