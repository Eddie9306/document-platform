import { Module } from "@nestjs/common";
import { PrismaModule } from "../infrastructure/database/prisma.module";
import { IdentityController } from "./identity.controller";
import { IdentityService } from "./identity.service";
import { WorkspaceGuard } from "./workspace.guard";

@Module({
  imports: [PrismaModule],
  controllers: [IdentityController],
  providers: [IdentityService, WorkspaceGuard],
  exports: [IdentityService, WorkspaceGuard],
})
export class IdentityModule {}
