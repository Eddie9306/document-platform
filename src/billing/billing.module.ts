import { Module } from "@nestjs/common";
import { WorkspaceViewModule } from "../workspace/workspace-view.module";
import { BillingController } from "./billing.controller";
import { PrismaModule } from "../infrastructure/database/prisma.module";
@Module({
  imports: [WorkspaceViewModule, PrismaModule],
  controllers: [BillingController],
})
export class BillingModule {}
