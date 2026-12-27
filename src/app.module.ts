import { Module } from "@nestjs/common";
import { DocumentsModule } from "./documents/documents.module";
import { WorkspaceDemos, WorkspaceSnapshot } from "./workspace-demos.service";
import { PublicController } from "./public.controller";
import { WorkspaceController } from "./workspace.controller";
import { IdentityModule } from "./identity/identity.module";

@Module({
  imports: [DocumentsModule],
  providers: [WorkspaceDemos, WorkspaceSnapshot],
  exports: [WorkspaceDemos, WorkspaceSnapshot, DocumentsModule],
})
class DemoDataModule {}

@Module({
  imports: [DemoDataModule, IdentityModule],
  controllers: [WorkspaceController],
})
class WorkspaceModule {}

@Module({
  imports: [DemoDataModule],
  controllers: [PublicController],
})
class PublicModule {}

@Module({ imports: [IdentityModule, WorkspaceModule, PublicModule] })
export class AppModule {}
