import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import { Request, Response } from "express";

import { isResetToken } from "./password-recovery.service";

@Catch(HttpException)
export class AuthFormFilter implements ExceptionFilter {
  catch(error: HttpException, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const payload = error.getResponse();
    const message =
      typeof payload === "object" && "message" in payload
        ? payload.message
        : error.message;
    const token = http.getRequest<Request>().body?.token;
    return http
      .getResponse<Response>()
      .status(error.getStatus())
      .render("layouts/auth", {
        token: isResetToken(token) ? token : "",
        invitationToken: http.getRequest<Request>().body?.invitation,
        mode: http.getRequest<Request>().route.path.split("/").pop(),
        error: Array.isArray(message) ? message[0] : message,
      });
  }
}
