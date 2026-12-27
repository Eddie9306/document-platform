import { Module } from "@nestjs/common";
import { WorkspaceDemos } from "./workspace-demos.service";
import { PublicController } from "./public.controller";
import { WorkspaceController } from "./workspace.controller";
import { IdentityModule } from "./identity/identity.module";

@Module({
  providers: [WorkspaceDemos],
  exports: [WorkspaceDemos],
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
