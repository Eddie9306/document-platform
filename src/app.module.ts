import { Module } from "@nestjs/common";
import { IdentityModule } from "./identity/identity.module";
import { WorkspaceModule } from "./workspace/workspace.module";
import { DocumentsModule } from "./documents/documents.module";
import { SharingModule } from "./sharing/sharing.module";
import { AnalyticsModule } from "./analytics/analytics.module";
import { BillingModule } from "./billing/billing.module";

@Module({
  imports: [
    IdentityModule,
    WorkspaceModule,
    DocumentsModule,
    SharingModule,
    AnalyticsModule,
    BillingModule,
  ],
})
export class AppModule {}
