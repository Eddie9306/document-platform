import {
  ArgumentsHost,
  BadRequestException,
  Body,
  Catch,
  ExceptionFilter,
  ForbiddenException,
  HttpException,
  NotFoundException,
  UseFilters,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { DocumentsService } from "../documents/documents.service";
import { RoomsService, roomSessionLifetime } from "./rooms.service";

@Catch(BadRequestException, ForbiddenException, NotFoundException)
class RoomUnavailable implements ExceptionFilter {
  catch(error: HttpException, host: ArgumentsHost) {
    const id = host.switchToHttp().getRequest<Request>().params.id;
    return host
      .switchToHttp()
      .getResponse<Response>()
      .status(error.getStatus())
      .render("public/room", { id, room: null, key: null });
  }
}

@UseFilters(RoomUnavailable)
@Controller("room/:id")
export class RoomViewerController {
  constructor(
    private readonly rooms: RoomsService,
    private readonly documents: DocumentsService,
  ) {}
  @Get("access/verify")
  review(
    @Param("id", ParseUUIDPipe) id: string,
    @Query("key") key: unknown,
    @Res() res: Response,
  ) {
    return res.render("public/room", {
      id,
      key: typeof key === "string" && /^[a-f0-9]{64}$/.test(key) ? key : null,
      room: null,
    });
  }
  @Post("access/verify")
  async confirm(
    @Param("id", ParseUUIDPipe) id: string,
    @Body("key") key: unknown,
    @Res() res: Response,
  ) {
    const token = await this.rooms.confirm(id, key);
    const path = "/room/" + id;
    res.cookie("folio_room", token, {
      path,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE !== "false",
      maxAge: roomSessionLifetime,
    });
    return res.redirect(303, path);
  }
  @Post("access")
  async renew(
    @Param("id", ParseUUIDPipe) id: string,
    @Body("email") email: unknown,
    @Res() res: Response,
  ) {
    await this.rooms.requestVerification(id, email);
    return res.render("public/room", { id, room: null, key: null, sent: true });
  }
  @Get()
  async show(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const room = await this.rooms.shared(id, req.headers.cookie);
    return res.render("public/room", { id, room, key: null });
  }
  @Get("documents/:doc/content")
  async content(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("doc", ParseUUIDPipe) doc: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { workspaceId } = await this.rooms.sharedDocument(
      id,
      doc,
      req.headers.cookie,
    );
    return res
      .type("application/pdf")
      .send(await this.documents.content(workspaceId, doc));
  }
}
