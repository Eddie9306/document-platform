import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UseFilters,
  ValidationPipe,
} from "@nestjs/common";
import { Request, Response } from "express";
import { IdentityService, lifetime, sessionCookie } from "./identity.service";

import { AuthFormFilter } from "./auth-form.filter";
import { LoginDto, RegisterDto } from "./dto/credentials.dto";

const credentialsPipe = new ValidationPipe({
  transform: true,
  whitelist: true,
});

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
  @Post("login")
  @UseFilters(AuthFormFilter)
  async login(@Body(credentialsPipe) body: LoginDto, @Res() res: Response) {
    return this.startSession(res, await this.identity.login(body));
  }

  @Post("register")
  @UseFilters(AuthFormFilter)
  async register(
    @Body(credentialsPipe) body: RegisterDto,
    @Res() res: Response,
  ) {
    return this.startSession(res, await this.identity.register(body));
  }

  private startSession(
    res: Response,
    session: { token: string; workspace: string },
  ) {
    res.cookie(sessionCookie, session.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE !== "false",
      maxAge: lifetime,
      path: "/",
    });
    return res.redirect(303, "/app/" + session.workspace);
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
