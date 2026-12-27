import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
  ValidationPipe,
} from "@nestjs/common";
import { Request, Response } from "express";
import { IdentityService, lifetime, sessionCookie } from "./identity.service";

import { AuthFormFilter } from "./auth-form.filter";
import { PasswordRecoveryService } from "./password-recovery.service";
import {
  EmailDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from "./dto/credentials.dto";

import { EmailVerificationService } from "./email-verification.service";

const credentialsPipe = new ValidationPipe({
  transform: true,
  whitelist: true,
});

@Controller()
export class IdentityController {
  constructor(
    private readonly identity: IdentityService,
    private readonly recovery: PasswordRecoveryService,
    private readonly verification: EmailVerificationService,
  ) {}
  @Get(["", "app"])
  async home(@Req() req: Request, @Res() res: Response) {
    const workspace = await this.identity.home(req);
    return res.redirect(workspace ? "/app/" + workspace : "/login");
  }
  @Get(["login", "register", "forgot-password"])
  form(@Req() req: Request, @Res() res: Response) {
    return res.render("layouts/auth", {
      mode: req.path.slice(1),
      invitationToken: req.query.invitation,
      error: "",
      resetComplete: req.path === "/login" && req.query.reset === "success",
    });
  }
  @Post("forgot-password")
  @UseFilters(AuthFormFilter)
  forgot(@Body(credentialsPipe) body: EmailDto, @Res() res: Response) {
    this.recovery.request(body.email);
    return res.render("layouts/auth", {
      mode: "forgot-password",
      submitted: true,
    });
  }

  @Get("reset-password")
  async resetForm(@Query("token") token: unknown, @Res() res: Response) {
    const valid = await this.recovery.valid(token);
    return res.status(valid ? 200 : 400).render("layouts/auth", {
      mode: "reset-password",
      token: valid ? token : "",
    });
  }

  @Post("reset-password")
  @UseFilters(AuthFormFilter)
  async reset(
    @Body(credentialsPipe) body: ResetPasswordDto,
    @Res() res: Response,
  ) {
    if (await this.recovery.reset(body.token, body.password))
      return res.redirect(303, "/login?reset=success");
    return res
      .status(400)
      .render("layouts/auth", { mode: "reset-password", token: "" });
  }

  @Get("verify-email")
  verificationPage(@Query("token") token: unknown, @Res() res: Response) {
    const valid = typeof token === "string" && /^[0-9a-f]{64}$/.test(token);
    return res.status(valid ? 200 : 400).render("layouts/auth", {
      mode: "verify-email",
      token: valid ? token : "",
      status: valid ? "confirm" : "invalid",
    });
  }
  @Post("verify-email")
  async verify(@Body("token") token: unknown, @Res() res: Response) {
    const verified = await this.verification.confirm(token);
    return res.status(verified ? 200 : 400).render("layouts/auth", {
      mode: "verify-email",
      token: "",
      status: verified ? "verified" : "invalid",
    });
  }
  @Post("verify-email/resend")
  async resend(@Req() req: Request, @Res() res: Response) {
    const user = await this.identity.user(req);
    if (!user) return res.redirect(303, "/login");
    const workspace = await this.identity.home(req);
    if (!workspace) return res.redirect(303, "/app");
    const notice = await this.verification.send(
      user.id,
      user.email,
      user.pendingEmail,
    );
    return res.redirect(
      303,
      "/app/" + workspace + "/settings?notice=" + encodeURIComponent(notice),
    );
  }
  @Post("login")
  @UseFilters(AuthFormFilter)
  async login(
    @Body(credentialsPipe) body: LoginDto,
    @Body("invitation") invitation: unknown,
    @Res() res: Response,
  ) {
    return this.startSession(res, await this.identity.login(body), invitation);
  }

  @Post("register")
  @UseFilters(AuthFormFilter)
  async register(
    @Body(credentialsPipe) body: RegisterDto,
    @Body("invitation") invitation: unknown,
    @Res() res: Response,
  ) {
    return this.startSession(
      res,
      await this.identity.register(body),
      invitation,
    );
  }

  private startSession(
    res: Response,
    session: { token: string; workspace: string; notice?: string },
    invitation: unknown,
  ) {
    res.cookie(sessionCookie, session.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE !== "false",
      maxAge: lifetime,
      path: "/",
    });
    if (typeof invitation === "string" && /^[a-f0-9]{64}$/.test(invitation))
      return res.redirect(303, "/invitation?token=" + invitation);
    return res.redirect(
      303,
      "/app/" +
        session.workspace +
        (session.notice ? "?notice=" + encodeURIComponent(session.notice) : ""),
    );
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
