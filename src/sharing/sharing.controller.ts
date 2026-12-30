import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { Request, Response } from "express";
import { WorkspacePage } from "../workspace/workspace-page.decorator";
import { WorkspaceViewService } from "../workspace/workspace-view.service";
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
    const linkId = await this.sharing.create(this.view.access, doc.id, b);
    return this.view.done(
      res,
      "/links/" + linkId + "/share",
      "Share link created",
    );
  }

  @Get("links/:id/share")
  async distribute(
    @Param("id", ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const data = await this.sharing.distribution(
      this.view.access.workspace.id,
      id,
    );
    return this.view.page(res, "Share document", "distribute", data);
  }

  @Post("links/:id/email")
  async email(
    @Param("id", ParseUUIDPipe) id: string,
    @Body("email") email: unknown,
    @Res() res: Response,
  ) {
    await this.sharing.emailLink(this.view.access, id, email);
    return this.view.done(
      res,
      "/links/" + id + "/share",
      "Email accepted for delivery",
    );
  }

  @Patch("links/:id")
  async editLink(
    @Res() res: Response,
    @Param("id") id: string,
    @Body() b: Record<string, string>,
  ) {
    await this.sharing.update(this.view.access, this.view.store.link(id).id, b);
    return this.view.done(res, "/links", "Link updated");
  }

  @Post("links/:id/revoke")
  async revoke(@Res() res: Response, @Param("id") id: string) {
    await this.sharing.revoke(this.view.access, this.view.store.link(id).id);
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
