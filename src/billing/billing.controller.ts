import { Controller, Get, Res } from "@nestjs/common";
import { Response } from "express";
import { IdentityService } from "../identity/identity.service";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { WorkspacePage } from "../workspace/workspace-page.decorator";
import { WorkspaceViewService } from "../workspace/workspace-view.service";
import { GiB, MiB, monthlyCents, pricing, seatCapacity } from "./plans";
import { documentUsage } from "./workspace-usage";

@WorkspacePage()
@Controller("app/:workspace")
export class BillingController {
  constructor(
    private readonly view: WorkspaceViewService,
    private readonly identity: IdentityService,
    private readonly db: PrismaService,
  ) {}
  @Get("settings/billing")
  async billing(@Res() res: Response) {
    this.identity.manage(this.view.access);
    const { id, plan, additionalSeats } = this.view.access.workspace;
    const [usage, seats, rooms, openRequests] = await Promise.all([
      documentUsage(this.db, id),
      this.db.membership.count({ where: { workspaceId: id } }),
      this.db.clientRoom.count({
        where: { workspaceId: id, archivedAt: null },
      }),
      this.db.documentRequest.count({
        where: { workspaceId: id, status: "OPEN" },
      }),
    ]);
    return this.view.page(res, "Settings", "settings", {
      usage,
      seats,
      rooms,
      openRequests,
      capacity: seatCapacity(plan, additionalSeats),
      price: pricing[plan],
      total: monthlyCents(plan, additionalSeats),
      GiB,
      MiB,
    });
  }
}
