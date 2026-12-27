-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('UPLOADING', 'PROCESSING', 'READY', 'FAILED', 'DELETED');

-- CreateTable
CREATE TABLE "Folder" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "parentId" UUID,
    "name" VARCHAR(100) NOT NULL,

    CONSTRAINT "Folder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "uploadedBy" UUID NOT NULL,
    "folderId" UUID,
    "name" VARCHAR(100) NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "format" VARCHAR(4) NOT NULL,
    "size" INTEGER NOT NULL,
    "pages" INTEGER,
    "status" "DocumentStatus" NOT NULL DEFAULT 'UPLOADING',
    "staged" BOOLEAN NOT NULL DEFAULT true,
    "originalKey" TEXT,
    "previewKey" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Folder_workspaceId_id_key" ON "Folder"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "Document_workspaceId_folderId_idx" ON "Document"("workspaceId", "folderId");

-- CreateIndex
CREATE INDEX "Document_status_leaseUntil_idx" ON "Document"("status", "leaseUntil");

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_workspaceId_parentId_fkey" FOREIGN KEY ("workspaceId", "parentId") REFERENCES "Folder"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_uploadedBy_fkey" FOREIGN KEY ("uploadedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_workspaceId_folderId_fkey" FOREIGN KEY ("workspaceId", "folderId") REFERENCES "Folder"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
