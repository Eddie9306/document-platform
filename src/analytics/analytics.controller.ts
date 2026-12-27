import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Req,
  Res,
} from "@nestjs/common";
import { Request, Response } from "express";
import { WorkspaceViewService } from "../workspace/workspace-view.service";
import { WorkspacePage } from "../workspace/workspace-page.decorator";

@WorkspacePage()
@Controller("app/:workspace")
export class AnalyticsController {
  constructor(private readonly view: WorkspaceViewService) {}
  @Get([
    "analytics",
    "analytics/summary",
    "analytics/activity",
    "documents/:id/analytics",
    "documents/:id/activity",
    "links/:id/analytics",
  ])
  analytics(@Req() r: Request, @Res() res: Response) {
    const ctx = this.view.context();
    const id = String(r.params.id || "");
    const doc = r.path.includes("/documents/") ? this.view.store.doc(id) : null;
    const link = r.path.includes("/links/") ? this.view.store.link(id) : null;
    return this.view.page(
      res,
      link ? link.name + " analytics" : "Analytics",
      r.path.endsWith("/activity") ? "activity" : "analytics",
      {
        doc,
        link,
        report: this.view.store.report(ctx.range, doc?.id, link?.id),
      },
    );
  }

  @Get("analytics/chart")
  chart() {
    return this.view.context().report.series;
  }

  @Get("analytics/sessions/:id")
  session(@Res() res: Response, @Param("id") id: string) {
    const visit = this.view.store.visits.find((v) => v.id === id);
    if (!visit) throw new NotFoundException();
    return this.view.page(res, "Session details", "session", { visit });
  }
}
