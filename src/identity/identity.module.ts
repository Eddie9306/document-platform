import { Module } from "@nestjs/common";
import { PrismaModule } from "../infrastructure/database/prisma.module";
import { PasswordRecoveryService } from "./password-recovery.service";
import { IdentityController } from "./identity.controller";
import { IdentityService } from "./identity.service";
import { WorkspaceGuard } from "./workspace.guard";

import { ResendService } from "../infrastructure/email/resend.service";
import { EmailVerificationService } from "./email-verification.service";

@Module({
  imports: [PrismaModule],
  controllers: [IdentityController],
  providers: [
    IdentityService,
    PasswordRecoveryService,
    WorkspaceGuard,
    ResendService,
    EmailVerificationService,
  ],
  exports: [IdentityService, WorkspaceGuard],
})
export class IdentityModule {}
