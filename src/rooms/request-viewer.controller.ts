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
import { RequestAccessService } from "./request-access.service";
import { roomSessionLifetime } from "./rooms.service";

import { RoomRequestsService } from "./room-requests.service";

@Catch(BadRequestException, ForbiddenException, NotFoundException)
class RequestUnavailable implements ExceptionFilter {
  catch(error: HttpException, host: ArgumentsHost) {
    const id = host.switchToHttp().getRequest<Request>().params.id;
    return host
      .switchToHttp()
      .getResponse<Response>()
      .status(error.getStatus())
      .render("public/request", { id, request: null, key: null });
  }
}

@UseFilters(RequestUnavailable)
@Controller("request/:id")
export class RequestViewerController {
  constructor(
    private readonly grants: RequestAccessService,
    private readonly requests: RoomRequestsService,
  ) {}
  @Get("access/verify")
  review(
    @Param("id", ParseUUIDPipe) id: string,
    @Query("key") key: unknown,
    @Res() res: Response,
  ) {
    return res.render("public/request", {
      id,
      key: typeof key === "string" && /^[a-f0-9]{64}$/.test(key) ? key : null,
      request: null,
    });
  }
  @Post("access/verify")
  async confirm(
    @Param("id", ParseUUIDPipe) id: string,
    @Body("key") key: unknown,
    @Res() res: Response,
  ) {
    const token = await this.grants.confirm(id, key);
    const path = "/request/" + id;
    res.cookie("folio_request", token, {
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
    await this.grants.send(id, email);
    return res.render("public/request", {
      id,
      request: null,
      key: null,
      sent: true,
    });
  }
  @Get()
  async show(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const request = await this.requests.publicDetail(id, req.headers.cookie);
    if (!request) throw new ForbiddenException();
    return res.render("public/request", { id, request, key: null });
  }
  @Post("items/:item/uploads")
  async upload(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("item", ParseUUIDPipe) item: string,
    @Body() body: { filename?: string; size?: number },
    @Req() req: Request,
  ) {
    return this.requests.begin(
      { publicToken: id },
      item,
      req.headers.cookie,
      body,
    );
  }
  @Post("items/:item/:doc/complete")
  async complete(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("item", ParseUUIDPipe) item: string,
    @Param("doc", ParseUUIDPipe) doc: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.requests.complete(
      { publicToken: id },
      item,
      doc,
      req.headers.cookie,
    );
    return res.set("HX-Redirect", "/request/" + id).sendStatus(200);
  }
  @Get("submissions/:doc/content")
  async submission(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("doc", ParseUUIDPipe) doc: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return res
      .type("application/pdf")
      .send(
        await this.requests.visitorFile(
          { publicToken: id },
          doc,
          req.headers.cookie,
        ),
      );
  }
}
