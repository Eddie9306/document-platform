import { Module } from "@nestjs/common";
import { IdentityModule } from "./identity/identity.module";
import { WorkspaceModule } from "./workspace/workspace.module";
import { DocumentsModule } from "./documents/documents.module";
import { SharingModule } from "./sharing/sharing.module";
import { AnalyticsModule } from "./analytics/analytics.module";
import { BillingModule } from "./billing/billing.module";

import { RoomsModule } from "./rooms/rooms.module";

@Module({
  imports: [
    IdentityModule,
    WorkspaceModule,
    DocumentsModule,
    SharingModule,
    AnalyticsModule,
    BillingModule,
    RoomsModule,
  ],
})
export class AppModule {}
