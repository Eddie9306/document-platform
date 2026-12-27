import { Module } from "@nestjs/common";
import { WorkspaceViewModule } from "../workspace/workspace-view.module";
import { BillingController } from "./billing.controller";
@Module({ imports: [WorkspaceViewModule], controllers: [BillingController] })
export class BillingModule {}
