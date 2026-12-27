import { Inject, Injectable } from "@nestjs/common";
import { REQUEST } from "@nestjs/core";
import { Response } from "express";
import type { WorkspacePageRequest } from "./workspace-snapshot.interceptor";

import { entitlements, MiB } from "../billing/plans";

@Injectable()
export class WorkspaceViewService {
  constructor(@Inject(REQUEST) private readonly req: WorkspacePageRequest) {}
  get access() {
    return this.req.access;
  }
  get base() {
    return "/app/" + this.access.workspace.id;
  }
  get store() {
    return this.req.store;
  }

  context() {
    const limits = entitlements[this.access.workspace.plan];
    const range =
      limits.advancedAnalytics &&
      [7, 30, 90, limits.historyDays].includes(Number(this.req.query.range))
        ? Number(this.req.query.range)
        : 30;
    return {
      s: this.store,
      base: this.base,
      access: this.access,
      range,
      limits,
      MiB,
      path: this.req.path,
      q: this.req.query,
      doc: null,
      link: null,
      folder: null,
      report: this.store.report(range),
    };
  }

  page(res: Response, title: string, view: string, data: object = {}) {
    const ctx = { ...this.context(), title, view, ...data };
    return res.render(
      this.req.get("HX-Request") ? "workspace/" + view : "layouts/app",
      ctx,
    );
  }

  done(res: Response, path: string, message: string) {
    res.set(
      "HX-Redirect",
      this.base + path + "?notice=" + encodeURIComponent(message),
    );
    return res.status(200).send("");
  }

  modal(res: Response, kind: string) {
    const link =
      this.req.params.id || this.req.query.link
        ? this.store.link(String(this.req.params.id || this.req.query.link))
        : null;
    const doc = link
      ? this.store.doc(link.doc)
      : this.req.query.doc
        ? this.store.doc(String(this.req.query.doc))
        : null;
    return res.render("components/modal", {
      ...this.context(),
      kind,
      link,
      doc,
    });
  }
}
