import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { DemoService, field } from "./demo.service";

@Controller("app/:workspace")
export class WorkspaceController {
  constructor(private readonly store: DemoService) {}

  private context(r: Request) {
    if (r.params.workspace !== "fieldwork") throw new NotFoundException();
    const range = [7, 30, 90].includes(Number(r.query.range))
      ? Number(r.query.range)
      : 30;
    return {
      s: this.store,
      base: "/app/fieldwork",
      range,
      path: r.path,
      q: r.query,
      doc: null,
      link: null,
      folder: null,
      report: this.store.report(range),
    };
  }

  private page(
    r: Request,
    res: Response,
    title: string,
    view: string,
    data: object = {},
  ) {
    const ctx = { ...this.context(r), title, view, ...data };
    return res.render(
      r.get("HX-Request") ? "workspace/" + view : "layouts/app",
      ctx,
    );
  }

  private done(res: Response, path: string, message: string) {
    res.set(
      "HX-Redirect",
      "/app/fieldwork" + path + "?notice=" + encodeURIComponent(message),
    );
    return res.status(200).send("");
  }

  @Get()
  overview(@Req() r: Request, @Res() res: Response) {
    return this.page(r, res, "Overview", "overview");
  }

  @Get("documents")
  documents(@Req() r: Request, @Res() res: Response) {
    const folder = String(r.query.folderId || "");
    const query = String(r.query.q || "").toLowerCase();
    const filter = r.query.filter;
    const match = this.store.docs.filter(
      (d) =>
        d.folder === folder &&
        d.name.toLowerCase().includes(query) &&
        (filter !== "shared" ||
          this.store.links.some(
            (l) => l.doc === d.id && this.store.state(l) === "Active",
          )),
    );
    const pages = Math.max(1, Math.ceil(match.length / 5));
    const page = Math.max(1, Math.min(pages, Number(r.query.page) || 1));
    return this.page(r, res, "Documents", "documents", {
      folder: folder ? this.store.folder(folder) : null,
      folders: this.store.folders.filter(
        (f) =>
          f.parent === folder &&
          f.name.toLowerCase().includes(query) &&
          filter !== "shared",
      ),
      docs: match.slice((page - 1) * 5, page * 5),
      page,
      pages,
      total: match.length,
    });
  }

  @Get("documents/:id")
  detail(@Req() r: Request, @Res() res: Response, @Param("id") id: string) {
    const doc = this.store.doc(id);
    return this.page(r, res, doc.name, "detail", { doc });
  }

  @Get(["links", "documents/:id/links"])
  links(@Req() r: Request, @Res() res: Response) {
    const doc = r.params.id ? this.store.doc(String(r.params.id)) : null;
    return this.page(r, res, "Share links", "links", { doc });
  }

  @Get([
    "analytics",
    "analytics/summary",
    "analytics/activity",
    "documents/:id/analytics",
    "documents/:id/activity",
    "links/:id/analytics",
  ])
  analytics(@Req() r: Request, @Res() res: Response) {
    const ctx = this.context(r);
    const id = String(r.params.id || "");
    const doc = r.path.includes("/documents/") ? this.store.doc(id) : null;
    const link = r.path.includes("/links/") ? this.store.link(id) : null;
    return this.page(
      r,
      res,
      link ? link.name + " analytics" : "Analytics",
      r.path.endsWith("/activity") ? "activity" : "analytics",
      { doc, link, report: this.store.report(ctx.range, doc?.id, link?.id) },
    );
  }

  @Get("analytics/chart")
  chart(@Req() r: Request) {
    return this.context(r).report.series;
  }

  @Get("analytics/sessions/:id")
  session(@Req() r: Request, @Res() res: Response, @Param("id") id: string) {
    const visit = this.store.visits.find((v) => v.id === id);
    if (!visit) throw new NotFoundException();
    return this.page(r, res, "Session details", "session", { visit });
  }

  @Get(["modals/:kind", "links/:id/edit"])
  modal(@Req() r: Request, @Res() res: Response) {
    const ctx = this.context(r),
      kind = String(r.params.kind || "share");
    if (
      ![
        "share",
        "upload",
        "folder",
        "rename",
        "move",
        "delete",
        "revoke",
      ].includes(kind)
    )
      throw new NotFoundException();
    const link =
      r.params.id || r.query.link
        ? this.store.link(String(r.params.id || r.query.link))
        : null;
    const doc = link
      ? this.store.doc(link.doc)
      : r.query.doc
        ? this.store.doc(String(r.query.doc))
        : null;
    return res.render("components/modal", { ...ctx, kind, link, doc });
  }

  @Post("documents/uploads")
  upload(
    @Req() r: Request,
    @Res() res: Response,
    @Body() b: Record<string, string>,
  ) {
    this.context(r);
    const d = this.store.saveDoc(null, b);
    return this.done(res, "/documents/" + d.id, "Sample PDF added");
  }

  @Post("documents/:id/complete")
  complete(@Req() r: Request, @Param("id") id: string) {
    this.context(r);
    return { id: this.store.doc(id).id, status: "ready" };
  }

  @Patch("documents/:id")
  editDoc(
    @Req() r: Request,
    @Res() res: Response,
    @Param("id") id: string,
    @Body() b: Record<string, string>,
  ) {
    this.context(r);
    this.store.saveDoc(id, b);
    return this.done(res, "/documents/" + id, "Document updated");
  }

  @Delete("documents/:id")
  deleteDoc(@Req() r: Request, @Res() res: Response, @Param("id") id: string) {
    this.context(r);
    this.store.deleteDoc(id);
    return this.done(res, "/documents", "Document deleted");
  }

  @Post("folders")
  addFolder(
    @Req() r: Request,
    @Res() res: Response,
    @Body() b: Record<string, string>,
  ) {
    this.context(r);
    if (b.parent) this.store.folder(b.parent);
    const f = {
      id: randomUUID(),
      name: field(b.name, "folder name"),
      parent: b.parent || "",
    };
    this.store.folders.push(f);
    return this.done(res, "/documents", "Folder created");
  }

  @Patch("folders/:id")
  renameFolder(
    @Req() r: Request,
    @Res() res: Response,
    @Param("id") id: string,
    @Body("name") name: string,
  ) {
    this.context(r);
    this.store.folder(id).name = field(name, "folder name");
    return this.done(res, "/documents", "Folder renamed");
  }

  @Delete("folders/:id")
  removeFolder(
    @Req() r: Request,
    @Res() res: Response,
    @Param("id") id: string,
  ) {
    this.context(r);
    this.store.folder(id);
    if (
      this.store.docs.some((d) => d.folder === id) ||
      this.store.folders.some((f) => f.parent === id)
    )
      throw new BadRequestException("Empty this folder first.");
    this.store.folders = this.store.folders.filter((f) => f.id !== id);
    return this.done(res, "/documents", "Folder removed");
  }

  @Post("documents/:id/links")
  createLink(
    @Req() r: Request,
    @Res() res: Response,
    @Param("id") id: string,
    @Body() b: Record<string, string>,
  ) {
    this.context(r);
    this.store.saveLink(this.store.doc(id), b);
    return this.done(res, "/documents/" + id, "Share link created");
  }

  @Patch("links/:id")
  editLink(
    @Req() r: Request,
    @Res() res: Response,
    @Param("id") id: string,
    @Body() b: Record<string, string>,
  ) {
    this.context(r);
    const l = this.store.link(id);
    this.store.saveLink(this.store.doc(l.doc), b, l);
    return this.done(res, "/links", "Link updated");
  }

  @Post("links/:id/revoke")
  revoke(@Req() r: Request, @Res() res: Response, @Param("id") id: string) {
    this.context(r);
    this.store.link(id).revoked = true;
    return this.done(res, "/links", "Link revoked");
  }

  @Get(["settings", "settings/members", "settings/billing"])
  settings(@Req() r: Request, @Res() res: Response) {
    return this.page(r, res, "Settings", "settings");
  }

  @Patch("settings")
  update(
    @Req() r: Request,
    @Res() res: Response,
    @Body() b: Record<string, string>,
  ) {
    this.context(r);
    if (b.workspace)
      this.store.workspace = field(b.workspace, "workspace name");
    else {
      const name = field(b.name, "name"),
        email = field(b.email, "email");
      if (!/^\S+@\S+\.\S+$/.test(email))
        throw new BadRequestException("Enter a valid email.");
      this.store.profile = { name, email };
      Object.assign(this.store.members[0], { name, email });
    }
    return this.done(res, "/settings", "Changes saved");
  }

  @Post("invitations")
  invite(
    @Req() r: Request,
    @Res() res: Response,
    @Body("email") email: string,
  ) {
    this.context(r);
    if (
      !/^\S+@\S+\.\S+$/.test(email) ||
      this.store.invitations
        .concat(this.store.members)
        .some((m) => m.email === email)
    )
      throw new BadRequestException("Enter a new email address.");
    this.store.invitations.push({ email, role: "Member" });
    return this.done(res, "/settings/members", "Demo invitation created");
  }

  @Patch("members/:id")
  role(
    @Req() r: Request,
    @Res() res: Response,
    @Param("id") id: string,
    @Body("role") role: string,
  ) {
    this.context(r);
    const member = this.store.members.find(
      (m) => m.id === id && id !== "owner",
    );
    if (!member || !["Admin", "Member"].includes(role))
      throw new BadRequestException();
    member.role = role;
    return this.done(res, "/settings/members", "Role updated");
  }

  @Delete("members/:id")
  removeMember(
    @Req() r: Request,
    @Res() res: Response,
    @Param("id") id: string,
  ) {
    this.context(r);
    if (id === "owner") throw new BadRequestException();
    this.store.members = this.store.members.filter((m) => m.id !== id);
    return this.done(res, "/settings/members", "Member removed");
  }

  @Post(["settings/billing/checkout", "settings/billing/portal"])
  plan(@Req() r: Request, @Res() res: Response, @Body("plan") plan: string) {
    this.context(r);
    if (!["Free", "Pro", "Business"].includes(plan))
      throw new BadRequestException();
    this.store.plan = plan;
    return this.done(res, "/settings/billing", "Demo plan updated");
  }
}
