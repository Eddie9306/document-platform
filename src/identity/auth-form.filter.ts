import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import { Request, Response } from "express";

@Catch(HttpException)
export class AuthFormFilter implements ExceptionFilter {
  catch(error: HttpException, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const payload = error.getResponse();
    const message =
      typeof payload === "object" && "message" in payload
        ? payload.message
        : error.message;
    return http
      .getResponse<Response>()
      .status(error.getStatus())
      .render("layouts/auth", {
        mode: http.getRequest<Request>().route.path.split("/").pop(),
        error: Array.isArray(message) ? message[0] : message,
      });
  }
}
