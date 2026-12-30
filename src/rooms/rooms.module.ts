import { Module } from "@nestjs/common";
import { DocumentsModule } from "../documents/documents.module";
import { PrismaModule } from "../infrastructure/database/prisma.module";
import { EmailModule } from "../infrastructure/email/email.module";
import { WorkspaceViewModule } from "../workspace/workspace-view.module";
import { RoomsController } from "./rooms.controller";
import { RoomViewerController } from "./room-viewer.controller";
import { RequestNoticesService } from "./request-notices.service";
import { RoomRequestsService } from "./room-requests.service";
import { RoomsService } from "./rooms.service";

import { WorkspaceRequestsController } from "./workspace-requests.controller";
import { RequestViewerController } from "./request-viewer.controller";
import { RequestAccessService } from "./request-access.service";

@Module({
  imports: [WorkspaceViewModule, DocumentsModule, PrismaModule, EmailModule],
  controllers: [
    RoomsController,
    RoomViewerController,
    WorkspaceRequestsController,
    RequestViewerController,
  ],
  providers: [
    RoomsService,
    RequestAccessService,
    RoomRequestsService,
    RequestNoticesService,
  ],
})
export class RoomsModule {}
