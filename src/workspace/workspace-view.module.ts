import { ActivityModule } from "../analytics/activity.module";
import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import { PrismaModule } from "../infrastructure/database/prisma.module";
import { WorkspaceDemos } from "./workspace-demos.service";
import { WorkspaceSnapshotInterceptor } from "./workspace-snapshot.interceptor";
import { WorkspaceViewService } from "./workspace-view.service";
import { WorkspaceSnapshotService } from "./workspace-snapshot.service";

@Module({
  imports: [ActivityModule, IdentityModule, PrismaModule],
  providers: [
    WorkspaceSnapshotService,
    WorkspaceDemos,
    WorkspaceSnapshotInterceptor,
    WorkspaceViewService,
  ],
  exports: [
    IdentityModule,
    WorkspaceSnapshotService,
    WorkspaceDemos,
    WorkspaceSnapshotInterceptor,
    WorkspaceViewService,
  ],
})
export class WorkspaceViewModule {}
