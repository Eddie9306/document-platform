import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
  Query,
  Res,
} from "@nestjs/common";
import { Request, Response } from "express";
import { SharingService, sampleToken } from "./sharing.service";
import { ViewerAccessService } from "./viewer-access.service";
import { join } from "node:path";
import { DocumentsService } from "../documents/documents.service";

import {
  ActivityService,
  pageEvents,
  uuidPattern,
} from "../analytics/activity.service";
import { WorkspaceDemos } from "../workspace/workspace-demos.service";

@Controller()
export class ViewerController {
  constructor(
    private readonly activity: ActivityService,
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
      store: null,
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
      doc: gated && l.allowedEmails?.length ? null : doc,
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
        doc: l.allowedEmails?.length ? null : doc,
        link: l,
        error: "Check the requested access details.",
      });
    if (l.allowedEmails?.length) {
      await this.accessService.requestVerification(l, credentials.email);
      return res.status(200).render("layouts/viewer", {
        mode: "sent",
        doc: null,
        link: l,
        error: "",
      });
    }
    await this.accessService.issue(res, l, credentials.email);
    return res.redirect(303, "/view/" + token);
  }

  @Get("view/:token/access/verify")
  async verifyPage(
    @Param("token") token: string,
    @Query("key") key: unknown,
    @Res() res: Response,
  ) {
    const { link } = await this.active(token);
    const valid =
      link.allowedEmails?.length &&
      typeof key === "string" &&
      /^[a-f0-9]{64}$/.test(key);
    return res.status(valid ? 200 : 410).render("layouts/viewer", {
      mode: valid ? "confirm" : "unavailable",
      doc: null,
      link,
      key: valid ? key : "",
      error: "",
    });
  }

  @Post("view/:token/access/verify")
  async confirm(
    @Param("token") token: string,
    @Body("key") key: unknown,
    @Res() res: Response,
  ) {
    const { link } = await this.active(token);
    if (!(await this.accessService.confirm(res, link, key)))
      return res.status(410).render("layouts/viewer", {
        mode: "verificationExpired",
        doc: null,
        link,
        error: "",
      });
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
    const downloading = r.path.endsWith("/download");
    if (downloading && !l.download) throw new ForbiddenException();
    const content = doc.workspaceId
      ? await this.documents.content(doc.workspaceId, doc.id)
      : null;
    if (downloading) {
      const id = r.query.session;
      if (id !== undefined && (typeof id !== "string" || !uuidPattern.test(id)))
        throw new ForbiddenException();
      const session = await this.accessService.session(g.digest, id);
      if (id && !session) throw new ForbiddenException();
      if (doc.workspaceId)
        await this.activity.download(
          {
            id: doc.id,
            workspaceId: doc.workspaceId,
            pages: doc.pages ?? null,
          },
          l.id,
          session?.id,
        );
      else if (store && session) {
        const v =
          store.visits.find((v) => v.id === session.id) ??
          store.visit(l, g.email, session);
        v.downloads++;
      }
      res.attachment(doc.name.replace(/\.(pdf|docx?|pptx?)$/i, "") + ".pdf");
    }
    if (content) return res.type("application/pdf").send(content);
    return res.sendFile(join(process.cwd(), "samples/proposal.pdf"));
  }

  @Post("view/:token/sessions")
  async session(
    @Req() r: Request,
    @Param("token") token: string,
    @Body("requestId") requestId: unknown,
  ) {
    const { link: l, store, doc } = await this.active(token);
    const g = await this.accessService.grant(r, l);
    if (!g) throw new ForbiddenException();
    if (!store && doc.workspaceId)
      return this.activity.open(
        g,
        { id: doc.id, workspaceId: doc.workspaceId, pages: doc.pages ?? null },
        l.id,
        requestId,
      );
    if (!store) throw new ForbiddenException();
    const session = await this.accessService.startSession(g.digest);
    const v = store.visit(l, g.email, session);
    return { id: v.id };
  }

  @Post("view/:token/events")
  async events(
    @Req() r: Request,
    @Param("token") token: string,
    @Body()
    b: { id: string; page?: number; seconds?: number; events?: unknown },
  ) {
    const { link, store, doc } = await this.active(token);
    const grant = await this.accessService.grant(r, link);
    if (!grant || typeof b?.id !== "string" || !uuidPattern.test(b.id))
      throw new ForbiddenException();
    const session = await this.accessService.session(grant.digest, b.id);
    if (!session) throw new ForbiddenException();
    if (!store) await this.activity.record(session, doc.pages ?? 1, b);
    else {
      // Keep the public sample separate from customer reporting.
      const visit =
        store.visits.find((v) => v.id === session.id) ??
        store.visit(link, grant.email, session);
      for (const e of pageEvents(session, doc.pages ?? 3, b)) {
        visit.pages[e.page] =
          (visit.pages[e.page] ?? 0) + (e.endMs - e.startMs) / 1000;
      }
    }
    return { ok: true };
  }
}
