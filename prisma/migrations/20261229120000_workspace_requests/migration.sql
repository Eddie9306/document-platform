ALTER TABLE "DocumentRequest"
  ALTER COLUMN "roomId" DROP NOT NULL,
  ALTER COLUMN "grantId" DROP NOT NULL,
  ADD COLUMN "publicToken" UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN "verificationDigest" CHAR(64),
  ADD COLUMN "verificationExpiresAt" TIMESTAMP(3),
  ADD COLUMN "sessionDigest" CHAR(64),
  ADD COLUMN "sessionExpiresAt" TIMESTAMP(3),
  ADD COLUMN "accessRevokedAt" TIMESTAMP(3),
  ADD CONSTRAINT "DocumentRequest_workspaceId_fkey" FOREIGN KEY ("workspaceId")
    REFERENCES "Workspace"("id") ON UPDATE CASCADE ON DELETE CASCADE;

CREATE UNIQUE INDEX "DocumentRequest_publicToken_key" ON "DocumentRequest"("publicToken");

-- An old assignment whose original room grant disappeared must stay inaccessible.
UPDATE "DocumentRequest" AS r SET "accessRevokedAt" = CURRENT_TIMESTAMP
WHERE NOT EXISTS (
  SELECT 1 FROM "RoomRecipient" AS g WHERE g."grantId" = r."grantId"
    AND g."roomId" = r."roomId" AND g.email = r.email
);
