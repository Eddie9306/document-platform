import {
  Body,
  Controller,
  Get,
  HttpException,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { Request, Response } from "express";
import { IdentityService, lifetime, sessionCookie } from "./identity.service";

@Controller()
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}
  @Get(["", "app"])
  async home(@Req() req: Request, @Res() res: Response) {
    const workspace = await this.identity.home(req);
    return res.redirect(workspace ? "/app/" + workspace : "/login");
  }
  @Get([
    "login",
    "register",
    "forgot-password",
    "reset-password",
    "verify-email",
  ])
  form(@Req() req: Request, @Res() res: Response) {
    return res.render("layouts/auth", { mode: req.path.slice(1), error: "" });
  }
  @Post(["login", "register"])
  async submit(
    @Req() req: Request,
    @Res() res: Response,
    @Body() body: Record<string, unknown>,
  ) {
    const mode = req.path === "/register" ? "register" : "login";
    try {
      const session = await this.identity[mode](body);
      res.cookie(sessionCookie, session.token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.COOKIE_SECURE !== "false",
        maxAge: lifetime,
        path: "/",
      });
      return res.redirect(303, "/app/" + session.workspace);
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      return res
        .status(error.getStatus())
        .render("layouts/auth", { mode, error: error.message });
    }
  }
  @Post("logout")
  async logout(@Req() req: Request, @Res() res: Response) {
    await this.identity.logout(req);
    res.clearCookie(sessionCookie, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE !== "false",
    });
    return res.redirect(303, "/login");
  }
}
