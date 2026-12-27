import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from "@nestjs/common";
import { DemoService } from "../demo.service";
import { WorkspaceRequest } from "../identity/workspace.guard";
import { WorkspaceSnapshotService } from "./workspace-snapshot.service";

export interface WorkspacePageRequest extends WorkspaceRequest {
  store: DemoService;
}
@Injectable()
export class WorkspaceSnapshotInterceptor implements NestInterceptor {
  constructor(private readonly snapshots: WorkspaceSnapshotService) {}
  async intercept(ctx: ExecutionContext, next: CallHandler) {
    const request = ctx.switchToHttp().getRequest<WorkspacePageRequest>();
    request.store = await this.snapshots.load(request.access.workspace.id);
    return next.handle();
  }
}
