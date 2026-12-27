import { Module } from "@nestjs/common";
import { PrismaModule } from "../infrastructure/database/prisma.module";
import { PasswordRecoveryService } from "./password-recovery.service";
import { IdentityController } from "./identity.controller";
import { IdentityService } from "./identity.service";
import { WorkspaceGuard } from "./workspace.guard";

import { EmailModule } from "../infrastructure/email/email.module";
import { EmailVerificationService } from "./email-verification.service";

@Module({
  imports: [PrismaModule, EmailModule],
  controllers: [IdentityController],
  providers: [
    IdentityService,
    PasswordRecoveryService,
    WorkspaceGuard,
    EmailVerificationService,
  ],
  exports: [IdentityService, WorkspaceGuard],
})
export class IdentityModule {}
