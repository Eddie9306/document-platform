import { ActivityModule } from "../analytics/activity.module";
import { WorkspaceViewModule } from "../workspace/workspace-view.module";
import { SharingController } from "./sharing.controller";
import { DocumentsModule } from "../documents/documents.module";
import { ViewerController } from "./viewer.controller";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../infrastructure/database/prisma.module";
import { SharingService } from "./sharing.service";
import { ViewerAccessService } from "./viewer-access.service";

import { EmailModule } from "../infrastructure/email/email.module";

@Module({
  imports: [
    EmailModule,
    ActivityModule,
    PrismaModule,
    WorkspaceViewModule,
    DocumentsModule,
  ],
  controllers: [SharingController, ViewerController],
  providers: [SharingService, ViewerAccessService],
  exports: [SharingService, ViewerAccessService],
})
export class SharingModule {}
