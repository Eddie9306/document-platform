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
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DocumentsService } from "./documents/documents.service";
import { Share } from "./demo.service";

import { WorkspaceDemos } from "./workspace-demos.service";

@Controller()
export class PublicController {
  constructor(
    private readonly demos: WorkspaceDemos,
    private readonly documents: DocumentsService,
  ) {}

  private grants = new Map<
    string,
    { link: string; revision: number; email: string; visit: string }
  >();
  private async active(token: string) {
    const store = await this.demos.forToken(token);
    const l = store.links.find(
      (x) =>
        x.token === token &&
        store.state(x) === "Active" &&
        store.docs.some((d) => d.id === x.doc),
    );
    if (!l) throw new NotFoundException();
    return { link: l, store };
  }

  private grant(r: Request, l: Share) {
    const cookie = (r.headers.cookie || "")
      .split("; ")
      .find((x) => x.startsWith("folio_view="))
      ?.slice(11);
    const g = this.grants.get(cookie || "");
    return g?.link === l.id && g.revision === l.revision ? g : undefined;
  }

  private issue(res: Response, l: Share, email = "") {
    const key = randomUUID();
    this.grants.set(key, {
      link: l.id,
      revision: l.revision,
      email,
      visit: "",
    });
    res.cookie("folio_view", key, {
      httpOnly: true,
      sameSite: "lax",
      path: "/view/" + l.token,
    });
  }

  @Get("view/:token")
  async viewer(
    @Req() r: Request,
    @Res() res: Response,
    @Param("token") token: string,
  ) {
    let resolved: Awaited<ReturnType<PublicController["active"]>>;
    try {
      resolved = await this.active(token);
    } catch {
      return res.status(410).render("layouts/viewer", {
        mode: "unavailable",
        doc: null,
        link: null,
        error: "",
      });
    }
    const { link: l, store } = resolved;
    const g = this.grant(r, l);
    const gated = (l.secret || l.email) && !g;
    if (!g && !gated) this.issue(res, l);
    return res.render("layouts/viewer", {
      mode: gated ? "access" : "viewer",
      doc: store.doc(l.doc),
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
    const { link: l, store } = await this.active(token);
    if (
      (l.email && !/^\S+@\S+\.\S+$/.test(b.email || "")) ||
      !store.matches(l, b.password)
    )
      return res.status(403).render("layouts/viewer", {
        mode: "access",
        doc: store.doc(l.doc),
        link: l,
        error: "Check the requested access details.",
      });
    this.issue(res, l, b.email || "");
    return res.redirect(303, "/view/" + token);
  }

  @Get(["view/:token/content", "view/:token/download"])
  async content(
    @Req() r: Request,
    @Res() res: Response,
    @Param("token") token: string,
  ) {
    const { link: l, store } = await this.active(token);
    const g = this.grant(r, l);
    if (!g) throw new ForbiddenException();
    if (r.path.endsWith("/download")) {
      if (!l.download) throw new ForbiddenException();
      const v = store.visits.find((v) => v.id === g.visit);
      if (v) v.downloads++;
      res.attachment(
        store.doc(l.doc).name.replace(/\.(pdf|docx?|pptx?)$/i, "") + ".pdf",
      );
    }
    const doc = store.doc(l.doc);
    if (doc.workspaceId)
      return res
        .type("application/pdf")
        .send(await this.documents.content(doc.workspaceId, doc.id));
    return res.sendFile(join(process.cwd(), "samples/proposal.pdf"));
  }

  @Post("view/:token/sessions")
  async session(@Req() r: Request, @Param("token") token: string) {
    const { link: l, store } = await this.active(token);
    const g = this.grant(r, l);
    if (!g) throw new ForbiddenException();
    const v = store.visit(l, g.email);
    g.visit = v.id;
    return { id: v.id };
  }

  @Post("view/:token/events")
  async events(
    @Req() r: Request,
    @Param("token") token: string,
    @Body() b: { id: string; page: number; seconds: number },
  ) {
    const { link: l, store } = await this.active(token),
      g = this.grant(r, l);
    const v =
      g?.visit === b.id &&
      store.visits.find((x) => x.id === b.id && x.link === l.id);
    if (
      !v ||
      !Number.isInteger(b.page) ||
      b.page < 1 ||
      b.page > (store.doc(l.doc).pages ?? 3) ||
      !Number.isFinite(b.seconds)
    )
      throw new ForbiddenException();
    v.pages[b.page] =
      (v.pages[b.page] || 0) + Math.max(0, Math.min(15, b.seconds));
    return { ok: true };
  }
}
