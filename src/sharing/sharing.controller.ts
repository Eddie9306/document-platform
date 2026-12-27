import {
  Controller,
  BadRequestException,
  Body,
  Get,
  Param,
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { Request, Response } from "express";
import { WorkspaceViewService } from "../workspace/workspace-view.service";
import { WorkspacePage } from "../workspace/workspace-page.decorator";
import { SharingService } from "./sharing.service";

@WorkspacePage()
@Controller("app/:workspace")
export class SharingController {
  constructor(
    private readonly view: WorkspaceViewService,
    private readonly sharing: SharingService,
  ) {}
  @Get(["links", "documents/:id/links"])
  links(@Req() r: Request, @Res() res: Response) {
    const doc = r.params.id ? this.view.store.doc(String(r.params.id)) : null;
    return this.view.page(res, "Share links", "links", { doc });
  }

  @Post("documents/:id/links")
  async createLink(
    @Res() res: Response,
    @Param("id") id: string,
    @Body() b: Record<string, string>,
  ) {
    const doc = this.view.store.doc(id);
    if (doc.status !== "READY")
      throw new BadRequestException("Wait for the preview before sharing.");
    await this.sharing.create(this.view.access.workspace.id, doc.id, b);
    return this.view.done(res, "/documents/" + id, "Share link created");
  }

  @Patch("links/:id")
  async editLink(
    @Res() res: Response,
    @Param("id") id: string,
    @Body() b: Record<string, string>,
  ) {
    await this.sharing.update(
      this.view.access.workspace.id,
      this.view.store.link(id).id,
      b,
    );
    return this.view.done(res, "/links", "Link updated");
  }

  @Post("links/:id/revoke")
  async revoke(@Res() res: Response, @Param("id") id: string) {
    await this.sharing.revoke(
      this.view.access.workspace.id,
      this.view.store.link(id).id,
    );
    return this.view.done(res, "/links", "Link revoked");
  }

  @Get(["modals/share", "links/:id/edit"])
  editForm(@Res() res: Response) {
    return this.view.modal(res, "share");
  }
  @Get("modals/revoke")
  revokeForm(@Res() res: Response) {
    return this.view.modal(res, "revoke");
  }
}
