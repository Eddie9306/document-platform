import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { WorkspacePage } from "../workspace/workspace-page.decorator";
import { WorkspaceViewService } from "../workspace/workspace-view.service";
import { RoomRequestsService } from "./room-requests.service";

@WorkspacePage()
@Controller("app/:workspace/requests")
export class WorkspaceRequestsController {
  constructor(
    private readonly view: WorkspaceViewService,
    private readonly requests: RoomRequestsService,
  ) {}

  @Get()
  async index(@Res() res: Response) {
    return this.view.page(res, "Request documents", "requests", {
      requests: await this.requests.list(this.view.access, null),
    });
  }

  @Post()
  async create(@Body() body: Record<string, unknown>, @Res() res: Response) {
    const request = await this.requests.create(this.view.access, null, body);
    return this.redirect(res, "/requests/" + request.id);
  }

  @Get(":id")
  async detail(@Param("id", ParseUUIDPipe) id: string, @Res() res: Response) {
    const request = await this.requests.detail(this.view.access, id);
    if (!request) throw new NotFoundException();
    const publicUrl = new URL(
      "/request/" + request.publicToken,
      process.env.PUBLIC_APP_URL,
    ).href;
    return this.view.page(res, request.title, "request", {
      request,
      publicUrl,
    });
  }

  @Post(":id/state")
  async change(
    @Param("id", ParseUUIDPipe) id: string,
    @Body("action") action: unknown,
    @Res() res: Response,
  ) {
    await this.requests.change(this.view.access, null, id, action);
    return this.redirect(res, "/requests/" + id);
  }

  @Post("submissions/:doc/review")
  async review(
    @Param("doc", ParseUUIDPipe) doc: string,
    @Body() body: Record<string, unknown>,
    @Res() res: Response,
  ) {
    const id = await this.requests.review(
      this.view.access,
      null,
      doc,
      body.action,
      body.note,
    );
    return this.redirect(res, "/requests/" + id);
  }

  @Get("submissions/:doc/content")
  async file(@Param("doc", ParseUUIDPipe) doc: string, @Res() res: Response) {
    return res
      .type("application/pdf")
      .send(await this.requests.staffFile(this.view.access, null, doc));
  }

  private redirect(res: Response, path: string) {
    if (res.req.get("HX-Request"))
      return res.set("HX-Redirect", this.view.base + path).sendStatus(200);
    return res.redirect(303, this.view.base + path);
  }
}
