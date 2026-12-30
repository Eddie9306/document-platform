import { ActivityService } from "../analytics/activity.service";
import { Injectable } from "@nestjs/common";
import { DemoService } from "../demo.service";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { linkView } from "../sharing/share-link-view";
import { WorkspaceDemos } from "./workspace-demos.service";

@Injectable()
export class WorkspaceSnapshotService {
  constructor(
    private readonly db: PrismaService,
    private readonly activity: ActivityService,
    private readonly demos: WorkspaceDemos,
  ) {}
  async load(id: string, includeHistory: boolean, historyDays: number) {
    const [documents, links, history] = await Promise.all([
      this.documents(id),
      this.links(id),
      includeHistory
        ? this.activity.history(id, historyDays)
        : { visits: [], downloads: [] },
    ]);
    return Object.assign(
      Object.create(this.demos.forWorkspace(id)) as DemoService,
      documents,
      { links, ...history },
    );
  }
  private async documents(workspaceId: string) {
    const [docs, folders] = await Promise.all([
      this.db.document.findMany({
        where: {
          workspaceId,
          requestItemId: null,
          status: { notIn: ["DELETED", "UPLOADING"] },
        },
        select: {
          id: true,
          folderId: true,
          name: true,
          format: true,
          pages: true,
          status: true,
          error: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      this.db.folder.findMany({
        where: { workspaceId },
        orderBy: { name: "asc" },
      }),
    ]);
    return {
      docs: docs.map((d) => ({
        id: d.id,
        workspaceId,
        name: d.name,
        format: d.format,
        status: d.status,
        pages: d.pages,
        error: d.error,
        folder: d.folderId ?? "",
        created: d.createdAt.getTime(),
        cover: 0,
      })),
      folders: folders.map((f) => ({
        id: f.id,
        name: f.name,
        parent: f.parentId ?? "",
      })),
    };
  }
  private async links(workspaceId: string) {
    const links = await this.db.shareLink.findMany({
      where: { document: { workspaceId, status: "READY" } },
      orderBy: { createdAt: "desc" },
    });
    return links.map(linkView);
  }
}
