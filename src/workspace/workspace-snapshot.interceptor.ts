import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from "@nestjs/common";
import { DemoService } from "../demo.service";
import { WorkspaceRequest } from "../identity/workspace.guard";
import { WorkspaceSnapshotService } from "./workspace-snapshot.service";

import { entitlements } from "../billing/plans";

export interface WorkspacePageRequest extends WorkspaceRequest {
  store: DemoService;
}
@Injectable()
export class WorkspaceSnapshotInterceptor implements NestInterceptor {
  constructor(private readonly snapshots: WorkspaceSnapshotService) {}
  async intercept(ctx: ExecutionContext, next: CallHandler) {
    const request = ctx.switchToHttp().getRequest<WorkspacePageRequest>();
    const path = request.path
      .slice(("/app/" + request.access.workspace.id).length)
      .replace(/\/$/, "");
    const includeHistory =
      request.method === "GET" &&
      (path === "" ||
        path === "/links" ||
        path.includes("/analytics") ||
        /^\/documents\/[^/]+(?:\/(links|activity))?$/.test(path));
    request.store = await this.snapshots.load(
      request.access.workspace.id,
      includeHistory,
      entitlements[request.access.workspace.plan].historyDays,
    );
    return next.handle();
  }
}
