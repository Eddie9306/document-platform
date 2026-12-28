import {
  BadRequestException,
  ServiceUnavailableException,
  Body,
  Controller,
  ForbiddenException,
  Headers,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { WorkspacePage } from "../workspace/workspace-page.decorator";
import { WorkspaceViewService } from "../workspace/workspace-view.service";
import { RoomsService } from "./rooms.service";

@WorkspacePage()
@Controller("app/:workspace/rooms")
export class RoomsController {
  constructor(
    private readonly view: WorkspaceViewService,
    private readonly rooms: RoomsService,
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
  async detail(@Param("id", ParseUUIDPipe) id: string, @Res() res: Response) {
    const room = await this.rooms.detail(this.view.access.workspace.id, id);
    return this.view.page(res, room.name, "room", { room });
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
