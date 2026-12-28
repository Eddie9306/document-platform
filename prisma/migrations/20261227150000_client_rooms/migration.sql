-- CreateTable
CREATE TABLE "ClientRoom" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "ClientRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomDocument" (
    "workspaceId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "documentId" UUID NOT NULL,

    CONSTRAINT "RoomDocument_pkey" PRIMARY KEY ("roomId","documentId")
);

-- CreateTable
CREATE TABLE "RoomRecipient" (
    "roomId" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "invitationDigest" CHAR(64),
    "invitationExpiresAt" TIMESTAMP(3),
    "sessionDigest" CHAR(64),
    "sessionExpiresAt" TIMESTAMP(3),

    CONSTRAINT "RoomRecipient_pkey" PRIMARY KEY ("roomId","email")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClientRoom_workspaceId_id_key" ON "ClientRoom"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "RoomDocument_workspaceId_documentId_idx" ON "RoomDocument"("workspaceId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "RoomRecipient_invitationDigest_key" ON "RoomRecipient"("invitationDigest");

-- CreateIndex
CREATE UNIQUE INDEX "RoomRecipient_sessionDigest_key" ON "RoomRecipient"("sessionDigest");

-- CreateIndex
CREATE UNIQUE INDEX "Document_workspaceId_id_key" ON "Document"("workspaceId", "id");

-- AddForeignKey
ALTER TABLE "ClientRoom" ADD CONSTRAINT "ClientRoom_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomDocument" ADD CONSTRAINT "RoomDocument_workspaceId_roomId_fkey" FOREIGN KEY ("workspaceId", "roomId") REFERENCES "ClientRoom"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomDocument" ADD CONSTRAINT "RoomDocument_workspaceId_documentId_fkey" FOREIGN KEY ("workspaceId", "documentId") REFERENCES "Document"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomRecipient" ADD CONSTRAINT "RoomRecipient_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ClientRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

