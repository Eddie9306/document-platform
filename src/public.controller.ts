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
import { DemoService, Share } from "./demo.service";

@Controller()
export class PublicController {
  constructor(private readonly store: DemoService) {}

  private grants = new Map<
    string,
    { link: string; revision: number; email: string; visit: string }
  >();
  private active(token: string) {
    const l = this.store.links.find(
      (x) =>
        x.token === token &&
        this.store.state(x) === "Active" &&
        this.store.docs.some((d) => d.id === x.doc),
    );
    if (!l) throw new NotFoundException();
    return l;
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

  @Get(["", "app"])
  app(@Res() res: Response) {
    return res.redirect("/app/fieldwork");
  }

  @Get([
    "login",
    "register",
    "forgot-password",
    "reset-password",
    "verify-email",
  ])
  auth(@Req() r: Request, @Res() res: Response) {
    return res.render("layouts/auth", { mode: r.path.slice(1) });
  }

  @Post(["login", "register", "forgot-password", "reset-password", "logout"])
  submit(@Req() r: Request, @Res() res: Response) {
    const dest: Record<string, string> = {
      "/logout": "/login",
      "/login": "/app",
      "/register": "/verify-email",
      "/forgot-password": "/reset-password",
      "/reset-password": "/login",
    };
    return res.redirect(303, dest[r.path]);
  }

  @Get("view/:token")
  viewer(
    @Req() r: Request,
    @Res() res: Response,
    @Param("token") token: string,
  ) {
    let l: Share;
    try {
      l = this.active(token);
    } catch {
      return res.status(410).render("layouts/viewer", {
        mode: "unavailable",
        doc: null,
        link: null,
        error: "",
      });
    }
    const g = this.grant(r, l);
    const gated = (l.secret || l.email) && !g;
    if (!g && !gated) this.issue(res, l);
    return res.render("layouts/viewer", {
      mode: gated ? "access" : "viewer",
      doc: this.store.doc(l.doc),
      link: l,
      error: "",
    });
  }

  @Post("view/:token/access")
  access(
    @Res() res: Response,
    @Param("token") token: string,
    @Body() b: Record<string, string>,
  ) {
    const l = this.active(token);
    if (
      (l.email && !/^\S+@\S+\.\S+$/.test(b.email || "")) ||
      !this.store.matches(l, b.password)
    )
      return res.status(403).render("layouts/viewer", {
        mode: "access",
        doc: this.store.doc(l.doc),
        link: l,
        error: "Check the requested access details.",
      });
    this.issue(res, l, b.email || "");
    return res.redirect(303, "/view/" + token);
  }

  @Get(["view/:token/content", "view/:token/download"])
  content(
    @Req() r: Request,
    @Res() res: Response,
    @Param("token") token: string,
  ) {
    const l = this.active(token);
    const g = this.grant(r, l);
    if (!g) throw new ForbiddenException();
    if (r.path.endsWith("/download")) {
      if (!l.download) throw new ForbiddenException();
      const v = this.store.visits.find((v) => v.id === g.visit);
      if (v) v.downloads++;
      res.attachment(this.store.doc(l.doc).name + ".pdf");
    }
    return res.sendFile(join(process.cwd(), "samples/proposal.pdf"));
  }

  @Post("view/:token/sessions")
  session(@Req() r: Request, @Param("token") token: string) {
    const l = this.active(token);
    const g = this.grant(r, l);
    if (!g) throw new ForbiddenException();
    const v = this.store.visit(l, g.email);
    g.visit = v.id;
    return { id: v.id };
  }

  @Post("view/:token/events")
  events(
    @Req() r: Request,
    @Param("token") token: string,
    @Body() b: { id: string; page: number; seconds: number },
  ) {
    const l = this.active(token),
      g = this.grant(r, l);
    const v =
      g?.visit === b.id &&
      this.store.visits.find((x) => x.id === b.id && x.link === l.id);
    if (!v || ![1, 2, 3].includes(b.page) || !Number.isFinite(b.seconds))
      throw new ForbiddenException();
    v.pages[b.page] =
      (v.pages[b.page] || 0) + Math.max(0, Math.min(15, b.seconds));
    return { ok: true };
  }
}
