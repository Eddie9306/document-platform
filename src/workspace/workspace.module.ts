import { Module } from "@nestjs/common";
import { WorkspaceViewModule } from "./workspace-view.module";
import { WorkspaceController } from "./workspace.controller";
@Module({ imports: [WorkspaceViewModule], controllers: [WorkspaceController] })
export class WorkspaceModule {}
