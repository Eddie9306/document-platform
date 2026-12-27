import {
  Controller,
  Body,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { Request, Response } from "express";
import { WorkspaceViewService } from "../workspace/workspace-view.service";
import { WorkspacePage } from "../workspace/workspace-page.decorator";
import { DocumentsService } from "./documents.service";

@WorkspacePage()
@Controller("app/:workspace")
export class DocumentsController {
  constructor(
    private readonly view: WorkspaceViewService,
    private readonly files: DocumentsService,
  ) {}
  @Get("documents")
  documents(@Req() r: Request, @Res() res: Response) {
    const folder = String(r.query.folderId || "");
    const query = String(r.query.q || "").toLowerCase();
    const filter = r.query.filter;
    const match = this.view.store.docs.filter(
      (d) =>
        d.folder === folder &&
        d.name.toLowerCase().includes(query) &&
        (filter !== "shared" ||
          this.view.store.links.some(
            (l) => l.doc === d.id && this.view.store.state(l) === "Active",
          )),
    );
    const pages = Math.max(1, Math.ceil(match.length / 5));
    const page = Math.max(1, Math.min(pages, Number(r.query.page) || 1));
    return this.view.page(res, "Documents", "documents", {
      folder: folder ? this.view.store.folder(folder) : null,
      folders: this.view.store.folders.filter(
        (f) =>
          f.parent === folder &&
          f.name.toLowerCase().includes(query) &&
          filter !== "shared",
      ),
      docs: match.slice((page - 1) * 5, page * 5),
      page,
      pages,
      total: match.length,
    });
  }

  @Get("documents/:id")
  detail(@Res() res: Response, @Param("id") id: string) {
    const doc = this.view.store.doc(id);
    return this.view.page(res, doc.name, "detail", { doc });
  }

  @Post("documents/uploads")
  upload(@Body() body: { filename?: string; size?: number; folder?: string }) {
    return this.files.begin(
      this.view.access.workspace.id,
      this.view.access.user.id,
      body,
    );
  }
  @Post("documents/:id/complete")
  async complete(@Param("id") id: string, @Res() res: Response) {
    await this.files.complete(
      this.view.access.workspace.id,
      id,
      this.view.access.user.id,
    );
    return this.view.done(res, "/documents/" + id, "Upload received");
  }
  @Get("documents/:id/status")
  previewStatus(@Param("id") id: string, @Res() res: Response) {
    const doc = this.view.store.doc(id);
    if (doc.status !== "PROCESSING") res.set("HX-Refresh", "true");
    return res.status(204).end();
  }

  @Get("documents/:id/content")
  async content(@Param("id") id: string, @Res() res: Response) {
    return res
      .type("application/pdf")
      .send(await this.files.content(this.view.access.workspace.id, id));
  }
  @Get("documents/:id/preview")
  showPreview(@Param("id") id: string, @Res() res: Response) {
    const doc = this.view.store.doc(id);
    if (doc.status !== "READY") throw new NotFoundException();
    return res.render("layouts/viewer", {
      mode: "viewer",
      doc,
      link: null,
      privateUrl: this.view.base + "/documents/" + id,
    });
  }
  @Post("documents/:id/retry")
  async retry(@Param("id") id: string, @Res() res: Response) {
    await this.files.retry(this.view.access.workspace.id, id);
    return this.view.done(res, "/documents/" + id, "Preview requested");
  }
  @Patch("documents/:id")
  async editDoc(
    @Res() res: Response,
    @Param("id") id: string,
    @Body() body: Record<string, string>,
  ) {
    await this.files.edit(this.view.access.workspace.id, id, body);
    return this.view.done(res, "/documents/" + id, "Document updated");
  }
  @Delete("documents/:id")
  async deleteDoc(@Res() res: Response, @Param("id") id: string) {
    await this.files.remove(this.view.access.workspace.id, id);
    return this.view.done(res, "/documents", "Document deleted");
  }
  @Post("folders")
  async addFolder(@Res() res: Response, @Body() b: Record<string, string>) {
    await this.files.addFolder(this.view.access.workspace.id, b.name, b.parent);
    return this.view.done(res, "/documents", "Folder created");
  }
  @Patch("folders/:id")
  async renameFolder(
    @Res() res: Response,
    @Param("id") id: string,
    @Body("name") name: string,
  ) {
    await this.files.renameFolder(this.view.access.workspace.id, id, name);
    return this.view.done(res, "/documents", "Folder renamed");
  }
  @Delete("folders/:id")
  async removeFolder(@Res() res: Response, @Param("id") id: string) {
    await this.files.removeFolder(this.view.access.workspace.id, id);
    return this.view.done(res, "/documents", "Folder removed");
  }

  @Get([
    "modals/upload",
    "modals/folder",
    "modals/rename",
    "modals/move",
    "modals/delete",
  ])
  modal(@Req() r: Request, @Res() res: Response) {
    return this.view.modal(
      res,
      r.path.split("/").filter(Boolean).pop()!.toLowerCase(),
    );
  }
}
