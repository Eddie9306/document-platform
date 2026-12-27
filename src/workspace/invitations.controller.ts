import { Body, Controller, Get, Post, Query, Req, Res } from "@nestjs/common";
import { Request, Response } from "express";
import { IdentityService } from "../identity/identity.service";
import { InvitationsService } from "./invitations.service";

@Controller("invitation")
export class InvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly identity: IdentityService,
  ) {}

  @Get()
  async page(
    @Query("token") token: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const invitation = await this.invitations.lookup(token);
    const user = invitation && (await this.identity.user(req));
    return res
      .status(invitation ? 200 : 410)
      .render("layouts/auth", { mode: "invitation", token, invitation, user });
  }

  @Post()
  async accept(
    @Body("token") token: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const user = await this.identity.user(req);
    if (!user)
      return res.redirect(
        303,
        typeof token === "string"
          ? "/invitation?token=" + encodeURIComponent(token)
          : "/login",
      );
    const workspace = await this.invitations.accept(token, user.id);
    if (!workspace)
      return res
        .status(410)
        .render("layouts/auth", { mode: "invitation", invitation: null });
    return res.redirect(303, "/app/" + workspace);
  }
}
