CREATE TYPE "Plan" AS ENUM ('FREE', 'PRO', 'TEAM');
ALTER TABLE "Workspace"
  ADD COLUMN "plan" "Plan" NOT NULL DEFAULT 'FREE',
  ADD COLUMN "additionalSeats" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "Workspace_valid_seats" CHECK ("additionalSeats" >= 0 AND ("plan" <> 'FREE' OR "additionalSeats" = 0));
CREATE INDEX "Document_workspaceId_status_createdAt_idx" ON "Document"("workspaceId", "status", "createdAt");
