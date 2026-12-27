import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { Request, Response } from "express";
import { SharingService, sampleToken } from "./sharing.service";
import { ViewerAccessService } from "./viewer-access.service";
import { join } from "node:path";
import { DocumentsService } from "../documents/documents.service";

import { WorkspaceDemos } from "../workspace/workspace-demos.service";

@Controller()
export class ViewerController {
  constructor(
    private readonly demos: WorkspaceDemos,
    private readonly sharing: SharingService,
    private readonly accessService: ViewerAccessService,
    private readonly documents: DocumentsService,
  ) {}

  private async active(token: string) {
    if (token === sampleToken) {
      const store = this.demos.publicSample;
      const link = store.links.find((l) => l.token === token)!;
      return { link, doc: store.doc(link.doc), store, passwordHash: null };
    }
    const resolved = await this.sharing.active(token);
    return {
      ...resolved,
      store: this.demos.forWorkspace(resolved.doc.workspaceId),
    };
  }

  @Get("view/:token")
  async viewer(
    @Req() r: Request,
    @Res() res: Response,
    @Param("token") token: string,
  ) {
    let resolved: Awaited<ReturnType<ViewerController["active"]>>;
    try {
      resolved = await this.active(token);
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      return res.status(410).render("layouts/viewer", {
        mode: "unavailable",
        doc: null,
        link: null,
        error: "",
      });
    }
    const { link: l, doc } = resolved;
    const g = await this.accessService.grant(r, l);
    const gated = (l.secret || l.email) && !g;
    if (!g && !gated) await this.accessService.issue(res, l);
    return res.render("layouts/viewer", {
      mode: gated ? "access" : "viewer",
      doc,
      link: l,
      error: "",
    });
  }

  @Post("view/:token/access")
  async access(
    @Res() res: Response,
    @Param("token") token: string,
    @Body() b: Record<string, string>,
  ) {
    const { link: l, doc, passwordHash } = await this.active(token);
    const credentials = await this.accessService.credentials(
      l,
      passwordHash,
      b,
    );
    if (!credentials)
      return res.status(403).render("layouts/viewer", {
        mode: "access",
        doc,
        link: l,
        error: "Check the requested access details.",
      });
    await this.accessService.issue(res, l, credentials.email);
    return res.redirect(303, "/view/" + token);
  }

  @Get(["view/:token/content", "view/:token/download"])
  async content(
    @Req() r: Request,
    @Res() res: Response,
    @Param("token") token: string,
  ) {
    const { link: l, store, doc } = await this.active(token);
    const g = await this.accessService.grant(r, l);
    if (!g) throw new ForbiddenException();
    if (r.path.endsWith("/download")) {
      if (!l.download) throw new ForbiddenException();
      const session = await this.accessService.session(g.digest);
      if (session) {
        const visit =
          store.visits.find((v) => v.id === session.id) ??
          store.visit(l, g.email, session);
        visit.downloads++;
      }
      res.attachment(doc.name.replace(/\.(pdf|docx?|pptx?)$/i, "") + ".pdf");
    }

    if (doc.workspaceId)
      return res
        .type("application/pdf")
        .send(await this.documents.content(doc.workspaceId, doc.id));
    return res.sendFile(join(process.cwd(), "samples/proposal.pdf"));
  }

  @Post("view/:token/sessions")
  async session(@Req() r: Request, @Param("token") token: string) {
    const { link: l, store } = await this.active(token);
    const g = await this.accessService.grant(r, l);
    if (!g) throw new ForbiddenException();
    const session = await this.accessService.startSession(g.digest);
    const v = store.visit(l, g.email, session);
    return { id: v.id };
  }

  @Post("view/:token/events")
  async events(
    @Req() r: Request,
    @Param("token") token: string,
    @Body() b: { id: string; page: number; seconds: number },
  ) {
    const { link: l, store, doc } = await this.active(token),
      g = await this.accessService.grant(r, l);
    if (
      !g ||
      typeof b.id !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(b.id) ||
      !Number.isInteger(b.page) ||
      b.page < 1 ||
      b.page > (doc.pages ?? 3) ||
      !Number.isFinite(b.seconds)
    )
      throw new ForbiddenException();
    const session = await this.accessService.session(g.digest, b.id);
    if (!session) throw new ForbiddenException();
    const v =
      store.visits.find((v) => v.id === session.id) ??
      store.visit(l, g.email, session);
    v.pages[b.page] =
      (v.pages[b.page] || 0) + Math.max(0, Math.min(15, b.seconds));
    return { ok: true };
  }
}
