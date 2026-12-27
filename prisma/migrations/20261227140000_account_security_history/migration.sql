CREATE TYPE "AccountSecurityAction" AS ENUM ('MFA_ENABLED', 'MFA_DISABLED', 'RECOVERY_CODE_USED');

CREATE TABLE "AccountSecurityEvent" (
    "id" BIGSERIAL PRIMARY KEY,
    "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "action" "AccountSecurityAction" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "AccountSecurityEvent_userId_id_idx" ON "AccountSecurityEvent"("userId", "id");
