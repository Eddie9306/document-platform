import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { MfaService } from "../identity/mfa.service";
import { cookieDigest } from "../identity/session";
import { WorkspacePage } from "./workspace-page.decorator";
import { WorkspaceViewService } from "./workspace-view.service";

@WorkspacePage()
@Controller("app/:workspace/settings/security")
export class AccountSecurityController {
  constructor(
    private readonly view: WorkspaceViewService,
    private readonly mfa: MfaService,
  ) {}
  private page(res: Response, data: object) {
    return this.view.page(res, "Account security", "settings", data);
  }
  @Get()
  async settings(@Res() res: Response) {
    const { id } = this.view.access.user;
    const [enabled, securityEvents] = await Promise.all([
      this.mfa.enabled(id),
      this.mfa.recentSecurityEvents(id),
    ]);
    return this.page(res, { enabled, securityEvents });
  }
  @Post("setup")
  async setup(
    @Req() req: Request,
    @Res() res: Response,
    @Body("password") password: unknown,
  ) {
    try {
      const setup = await this.mfa.begin(
        this.view.access.user.id,
        cookieDigest(req),
        password,
      );
      return this.page(res.status(200), { confirmSetup: true, setup });
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      return this.page(res.status(e.getStatus()), {
        enabled: await this.mfa.enabled(this.view.access.user.id),
        mfaError: e.message,
      });
    }
  }
  @Post("activate")
  async activate(
    @Req() req: Request,
    @Res() res: Response,
    @Body("code") code: unknown,
  ) {
    try {
      const codes = await this.mfa.activate(
        this.view.access.user.id,
        cookieDigest(req),
        code,
      );
      return this.page(res.status(200), { codes });
    } catch (e) {
      if (!(e instanceof BadRequestException)) throw e;
      return this.page(res.status(400), {
        confirmSetup: true,
        mfaError: e.message,
      });
    }
  }
  @Post("disable")
  async disable(
    @Req() req: Request,
    @Res() res: Response,
    @Body("password") password: unknown,
    @Body("code") code: unknown,
  ) {
    try {
      await this.mfa.disable(
        this.view.access.user.id,
        cookieDigest(req),
        password,
        code,
      );
      return res.redirect(303, this.view.base + "/settings/security");
    } catch (e) {
      if (!(e instanceof BadRequestException)) throw e;
      return this.page(res.status(400), {
        enabled: await this.mfa.enabled(this.view.access.user.id),
        mfaError: e.message,
      });
    }
  }
}
