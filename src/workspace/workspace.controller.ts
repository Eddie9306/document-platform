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
  Res,
} from "@nestjs/common";
import { Request, Response } from "express";
import { WorkspaceViewService } from "./workspace-view.service";
import { WorkspacePage } from "./workspace-page.decorator";
import { IdentityService } from "../identity/identity.service";

@WorkspacePage()
@Controller("app/:workspace")
export class WorkspaceController {
  constructor(
    private readonly view: WorkspaceViewService,
    private readonly identity: IdentityService,
  ) {}
  @Get()
  overview(@Res() res: Response) {
    return this.view.page(res, "Overview", "overview");
  }

  @Get(["settings", "settings/members"])
  async settings(@Req() r: Request, @Res() res: Response) {
    return this.view.page(res, "Settings", "settings", {
      members: r.path.endsWith("/members")
        ? await this.identity.members(this.view.access.workspace.id)
        : [],
    });
  }

  @Patch("settings")
  async update(@Res() res: Response, @Body() b: Record<string, string>) {
    const notice = await this.identity.settings(this.view.access, b);
    return this.view.done(res, "/settings", notice ?? "Changes saved");
  }

  @Post("invitations")
  async invite(@Res() res: Response, @Body("email") email: string) {
    this.identity.manage(this.view.access);
    if (
      !/^\S+@\S+\.\S+$/.test(email) ||
      this.view.store.invitations
        .concat(await this.identity.members(this.view.access.workspace.id))
        .some((m) => m.email === email)
    )
      throw new BadRequestException("Enter a new email address.");
    this.view.store.invitations.push({ email, role: "Member" });
    return this.view.done(res, "/settings/members", "Demo invitation created");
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
