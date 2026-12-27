import { WorkspaceViewModule } from "../workspace/workspace-view.module";
import { DocumentsController } from "./documents.controller";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../infrastructure/database/prisma.module";
import { DocumentsService } from "./documents.service";
import { StorageService } from "./storage.service";

@Module({
  imports: [PrismaModule, WorkspaceViewModule],
  controllers: [DocumentsController],
  providers: [StorageService, DocumentsService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
