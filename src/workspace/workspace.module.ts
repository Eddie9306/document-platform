import { Module } from "@nestjs/common";
import { WorkspaceViewModule } from "./workspace-view.module";
import { WorkspaceController } from "./workspace.controller";
import { InvitationsController } from "./invitations.controller";
import { InvitationsService } from "./invitations.service";
import { EmailModule } from "../infrastructure/email/email.module";
import { PrismaModule } from "../infrastructure/database/prisma.module";
import { WorkspaceAuditService } from "./workspace-audit.service";
import { AccountSecurityController } from "./account-security.controller";
@Module({
  imports: [WorkspaceViewModule, EmailModule, PrismaModule],
  controllers: [
    AccountSecurityController,
    WorkspaceController,
    InvitationsController,
  ],
  providers: [InvitationsService, WorkspaceAuditService],
})
export class WorkspaceModule {}
