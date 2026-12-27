import {
  Controller,
  BadRequestException,
  Body,
  Get,
  Post,
  Res,
} from "@nestjs/common";
import { Response } from "express";
import { WorkspaceViewService } from "../workspace/workspace-view.service";
import { WorkspacePage } from "../workspace/workspace-page.decorator";
import { IdentityService } from "../identity/identity.service";
import { WorkspaceDemos } from "../workspace/workspace-demos.service";

@WorkspacePage()
@Controller("app/:workspace")
export class BillingController {
  constructor(
    private readonly view: WorkspaceViewService,
    private readonly identity: IdentityService,
    private readonly demos: WorkspaceDemos,
  ) {}
  @Get("settings/billing")
  billing(@Res() res: Response) {
    return this.view.page(res, "Settings", "settings", { members: [] });
  }
  @Post(["settings/billing/checkout", "settings/billing/portal"])
  plan(@Res() res: Response, @Body("plan") plan: string) {
    this.identity.manage(this.view.access);
    if (!["Free", "Pro", "Business"].includes(plan))
      throw new BadRequestException();
    this.demos.forWorkspace(this.view.access.workspace.id).plan = plan;
    return this.view.done(res, "/settings/billing", "Demo plan updated");
  }
}
