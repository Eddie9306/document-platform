-- CreateEnum
CREATE TYPE "RequestState" AS ENUM ('DRAFT', 'OPEN', 'CANCELED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "SubmissionReview" AS ENUM ('APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "requestItemId" UUID,
ADD COLUMN     "review" "SubmissionReview",
ADD COLUMN     "reviewNote" VARCHAR(500),
ALTER COLUMN "uploadedBy" DROP NOT NULL;

-- AlterTable
ALTER TABLE "RoomRecipient" ADD COLUMN     "grantId" UUID NOT NULL DEFAULT gen_random_uuid();

-- CreateTable
CREATE TABLE "DocumentRequest" (
    "openingNoticeAt" TIMESTAMP(3),
    "reminderAt" TIMESTAMP(3),
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "grantId" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "dueDate" DATE,
    "status" "RequestState" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestItem" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "RequestItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentRequest_workspaceId_status_idx" ON "DocumentRequest"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "DocumentRequest_roomId_grantId_idx" ON "DocumentRequest"("roomId", "grantId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentRequest_workspaceId_id_key" ON "DocumentRequest"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RequestItem_workspaceId_id_key" ON "RequestItem"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RequestItem_requestId_position_key" ON "RequestItem"("requestId", "position");

-- CreateIndex
CREATE INDEX "Document_requestItemId_createdAt_idx" ON "Document"("requestItemId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RoomRecipient_grantId_key" ON "RoomRecipient"("grantId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_workspaceId_requestItemId_fkey" FOREIGN KEY ("workspaceId", "requestItemId") REFERENCES "RequestItem"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentRequest" ADD CONSTRAINT "DocumentRequest_workspaceId_roomId_fkey" FOREIGN KEY ("workspaceId", "roomId") REFERENCES "ClientRoom"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestItem" ADD CONSTRAINT "RequestItem_workspaceId_requestId_fkey" FOREIGN KEY ("workspaceId", "requestId") REFERENCES "DocumentRequest"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

