import {
  BadRequestException,
  ServiceUnavailableException,
  Body,
  Controller,
  ForbiddenException,
  Headers,
  Get,
  Param,
  Query,
  ParseUUIDPipe,
  Post,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { WorkspacePage } from "../workspace/workspace-page.decorator";
import { WorkspaceViewService } from "../workspace/workspace-view.service";
import { RoomsService } from "./rooms.service";

import { RoomRequestsService } from "./room-requests.service";

@WorkspacePage()
@Controller("app/:workspace/rooms")
export class RoomsController {
  constructor(
    private readonly view: WorkspaceViewService,
    private readonly rooms: RoomsService,
    private readonly requests: RoomRequestsService,
  ) {}
  @Get()
  async index(@Res() res: Response) {
    return this.view.page(res, "Client rooms", "rooms", {
      rooms: await this.rooms.list(this.view.access.workspace.id),
    });
  }
  @Get("modals/create")
  createForm(@Res() res: Response) {
    if (this.view.access.role === "Member") throw new ForbiddenException();
    return this.view.modal(res, "room");
  }
  @Get(":id")
  async detail(
    @Param("id", ParseUUIDPipe) id: string,
    @Res() res: Response,
    @Query("tab") tab?: string,
  ) {
    const room = await this.rooms.detail(this.view.access.workspace.id, id);
    return this.view.page(res, room.name, "room", {
      room,
      requests:
        tab === "requests"
          ? await this.requests.list(this.view.access, id)
          : [],
    });
  }
  @Post()
  async create(
    @Body("name") name: unknown,
    @Res() res: Response,
    @Headers("hx-request") hx?: string,
  ) {
    const room = await this.rooms.create(this.view.access, name);
    if (hx === "true")
      return this.view.done(res, "/rooms/" + room.id, "Room created");
    return res.redirect(303, this.view.base + "/rooms/" + room.id);
  }
  private requestPage(res: Response, id: string) {
    const path = this.view.base + "/rooms/" + id + "?tab=requests";
    if (res.req.get("HX-Request"))
      return res.set("HX-Redirect", path).sendStatus(200);
    return res.redirect(303, path);
  }
  @Post(":id/requests")
  async createRequest(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: Record<string, unknown>,
    @Res() res: Response,
  ) {
    await this.requests.create(this.view.access, id, body);
    return this.requestPage(res, id);
  }
  @Post(":id/requests/:request/state")
  async changeRequest(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("request", ParseUUIDPipe) request: string,
    @Body("action") action: unknown,
    @Res() res: Response,
  ) {
    await this.requests.change(this.view.access, id, request, action);
    return this.requestPage(res, id);
  }
  @Post(":id/submissions/:doc/review")
  async review(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("doc", ParseUUIDPipe) doc: string,
    @Body() body: Record<string, unknown>,
    @Res() res: Response,
  ) {
    await this.requests.review(
      this.view.access,
      id,
      doc,
      body.action,
      body.note,
    );
    return this.requestPage(res, id);
  }
  @Get(":id/submissions/:doc/content")
  async submission(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("doc", ParseUUIDPipe) doc: string,
    @Res() res: Response,
  ) {
    return res
      .type("application/pdf")
      .send(await this.requests.staffFile(this.view.access, id, doc));
  }
  @Post(":id/access/end-date")
  async endDate(
    @Param("id", ParseUUIDPipe) id: string,
    @Body("date") date: unknown,
    @Res() res: Response,
  ) {
    await this.rooms.setAccessEndDate(this.view.access, id, date);
    return res.redirect(303, this.view.base + "/rooms/" + id + "?tab=settings");
  }
  @Post(":id/archive")
  async archive(@Param("id", ParseUUIDPipe) id: string, @Res() res: Response) {
    await this.rooms.archive(this.view.access, id);
    return res.redirect(303, this.view.base + "/rooms");
  }
  @Post(":id/documents")
  async attach(
    @Param("id", ParseUUIDPipe) id: string,
    @Body("documentId", ParseUUIDPipe) documentId: string,
    @Res() res: Response,
  ) {
    await this.rooms.changeDocument(this.view.access, id, documentId, true);
    return res.redirect(303, this.view.base + "/rooms/" + id);
  }
  @Post(":id/documents/:doc/remove")
  async remove(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("doc", ParseUUIDPipe) doc: string,
    @Res() res: Response,
  ) {
    await this.rooms.changeDocument(this.view.access, id, doc, false);
    return res.redirect(303, this.view.base + "/rooms/" + id);
  }
  @Post(":id/invitations")
  async invite(
    @Param("id", ParseUUIDPipe) id: string,
    @Body("email") email: unknown,
    @Res() res: Response,
  ) {
    try {
      await this.rooms.invite(this.view.access, id, email);
    } catch (error) {
      if (
        !(
          error instanceof ServiceUnavailableException ||
          error instanceof BadRequestException
        )
      )
        throw error;
      const room = await this.rooms.detail(this.view.access.workspace.id, id);
      const testSender = /@resend\.dev>?$/i.test(
        (process.env.EMAIL_FROM || "onboarding@resend.dev").trim(),
      );
      return this.view.page(res.status(error.getStatus()), room.name, "room", {
        room,
        invitationEmail: typeof email === "string" ? email : "",
        invitationError:
          error instanceof ServiceUnavailableException && testSender
            ? "Invitation could not be sent. With the Resend test sender, use the email address associated with the Resend account."
            : error.message,
      });
    }
    return res.redirect(
      303,
      this.view.base + "/rooms/" + id + "?tab=people&notice=Invitation%20sent",
    );
  }
  @Post(":id/access/revoke")
  async revoke(
    @Param("id", ParseUUIDPipe) id: string,
    @Body("email") email: unknown,
    @Res() res: Response,
  ) {
    await this.rooms.revoke(this.view.access, id, email);
    return res.redirect(303, this.view.base + "/rooms/" + id + "?tab=people");
  }
}
