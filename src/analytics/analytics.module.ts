import { Module } from "@nestjs/common";
import { WorkspaceViewModule } from "../workspace/workspace-view.module";
import { AnalyticsController } from "./analytics.controller";
@Module({ imports: [WorkspaceViewModule], controllers: [AnalyticsController] })
export class AnalyticsModule {}
