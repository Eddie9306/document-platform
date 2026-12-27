import {
  Controller,
  BadRequestException,
  Body,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  Query,
  Res,
} from "@nestjs/common";
import { Request, Response } from "express";
import { WorkspaceViewService } from "./workspace-view.service";
import { WorkspacePage } from "./workspace-page.decorator";
import { IdentityService } from "../identity/identity.service";

import { InvitationsService } from "./invitations.service";

import { WorkspaceAuditService } from "./workspace-audit.service";

@WorkspacePage()
@Controller("app/:workspace")
export class WorkspaceController {
  constructor(
    private readonly view: WorkspaceViewService,
    private readonly identity: IdentityService,
    private readonly invitations: InvitationsService,
    private readonly audit: WorkspaceAuditService,
  ) {}
  @Get()
  overview(@Res() res: Response) {
    return this.view.page(res, "Overview", "overview");
  }

  @Get(["settings", "settings/members"])
  async settings(@Req() r: Request, @Res() res: Response) {
    return this.view.page(res, "Settings", "settings", {
      invitations:
        r.path.endsWith("/members") && this.view.access.role !== "Member"
          ? await this.invitations.list(this.view.access.workspace.id)
          : [],
      members: r.path.endsWith("/members")
        ? await this.identity.members(this.view.access.workspace.id)
        : [],
    });
  }

  @Get("settings/audit")
  async auditLog(@Query("before") before: unknown, @Res() res: Response) {
    return this.view.page(
      res,
      "Audit log",
      "settings",
      await this.audit.list(this.view.access, before),
    );
  }

  @Patch("settings")
  async update(@Res() res: Response, @Body() b: Record<string, string>) {
    const notice = await this.identity.settings(this.view.access, b);
    return this.view.done(res, "/settings", notice ?? "Changes saved");
  }

  @Post("invitations")
  async invite(
    @Res() res: Response,
    @Body("email") email: unknown,
    @Body("role") role: unknown,
  ) {
    await this.invitations.issue(this.view.access, email, role);
    return this.view.done(res, "/settings/members", "Invitation sent");
  }

  @Post("invitations/cancel")
  async cancel(@Res() res: Response, @Body("email") email: unknown) {
    await this.invitations.cancel(this.view.access, email);
    return this.view.done(res, "/settings/members", "Invitation canceled");
  }

  @Patch("members/:id")
  async role(
    @Res() res: Response,
    @Param("id") id: string,
    @Body("role") role: string,
  ) {
    if (!role) throw new BadRequestException("Choose a valid role.");
    await this.identity.changeMember(this.view.access, id, role);
    return this.view.done(res, "/settings/members", "Role updated");
  }

  @Delete("members/:id")
  async removeMember(@Res() res: Response, @Param("id") id: string) {
    await this.identity.changeMember(this.view.access, id);
    return this.view.done(res, "/settings/members", "Member removed");
  }
}
