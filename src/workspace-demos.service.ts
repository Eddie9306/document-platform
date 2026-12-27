import {
  Injectable,
  NotFoundException,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from "@nestjs/common";
import { DemoService } from "./demo.service";
import { DocumentsService } from "./documents/documents.service";
import type { WorkspaceRequest } from "./identity/workspace.guard";

@Injectable()
export class WorkspaceDemos {
  private readonly workspaces = new Map<string, DemoService>();
  private readonly publicSample = new DemoService();
  constructor(private readonly documents: DocumentsService) {}
  forWorkspace(id: string) {
    let store = this.workspaces.get(id);
    if (!store) {
      store = new DemoService(false);
      this.workspaces.set(id, store);
    }
    return store;
  }
  async snapshot(id: string) {
    const shared = this.forWorkspace(id);
    // Share prototype links and visits, but resolve document metadata from PostgreSQL per request.
    return Object.assign(
      Object.create(shared) as DemoService,
      await this.documents.list(id),
    );
  }
  async forToken(token: string) {
    if (token === "northline-preview") return this.publicSample;
    for (const [id, store] of this.workspaces) {
      if (store.links.some((link) => link.token === token))
        return this.snapshot(id);
    }
    throw new NotFoundException();
  }
}
export interface DocumentRequest extends WorkspaceRequest {
  store: DemoService;
}
@Injectable()
export class WorkspaceSnapshot implements NestInterceptor {
  constructor(private readonly demos: WorkspaceDemos) {}
  async intercept(ctx: ExecutionContext, next: CallHandler) {
    const request = ctx.switchToHttp().getRequest<DocumentRequest>();
    request.store = await this.demos.snapshot(request.access.workspace.id);
    return next.handle();
  }
}
