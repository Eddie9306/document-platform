import { field } from "./shared/field";
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  randomUUID,
  scryptSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export interface DocumentItem {
  workspaceId?: string;
  pages?: number | null;
  status?: string;
  id: string;
  name: string;
  folder: string;
  created: number;
  cover: number;
}
export interface Share {
  id: string;
  token: string;
  doc: string;
  name: string;
  email: boolean;
  secret: string;
  expires: string;
  download: boolean;
  revoked: boolean;
  revision: number;
}
export interface Visit {
  id: string;
  link: string;
  doc: string;
  email: string;
  time: number;
  pages: Record<number, number>;
  downloads: number;
}
export const days = 86400000;
const names = [
  "Northline brand proposal",
  "Annual impact report",
  "Fieldwork capabilities",
  "Studio credentials",
  "Meridian partnership brief",
  "Autumn campaign strategy",
  "New business proposal",
  "Design systems overview",
  "Client onboarding guide",
  "Quarterly investor update",
  "Content strategy proposal",
  "Launch research report",
];
@Injectable()
export class DemoService {
  plan = "Pro";
  folders = [
    { id: "proposals", name: "Proposals", parent: "" },
    { id: "reports", name: "Reports", parent: "" },
    { id: "studio", name: "Studio library", parent: "" },
  ];
  docs: DocumentItem[] = names.map((name, i) => ({
    id: "doc-" + (i + 1),
    name,
    folder: i < 7 ? "" : this.folders[i % 3].id,
    created: Date.now() - (i + 1) * days,
    cover: i % 3,
  }));
  links: Share[] = this.docs.map((d, i) => ({
    id: "link-" + i,
    token: i === 0 ? "northline-preview" : randomUUID(),
    doc: d.id,
    name: ["Client review", "Leadership team", "Partner preview"][i % 3],
    email: false,
    secret: "",
    expires: i === 10 ? "2020-01-01" : "",
    download: true,
    revoked: i === 11,
    revision: 0,
  }));
  invitations: { email: string; role: string }[] = [];
  visits: Visit[] = [];
  constructor(seed = true) {
    if (!seed) {
      this.folders = [];
      this.docs = [];
      this.links = [];
      this.plan = "Free";
      return;
    }
    for (let day = 0; day < 88; day++) {
      const count = Math.round(
        8 +
          5 * Math.sin(day * 0.72) +
          2 * Math.cos(day * 1.9) +
          (88 - day) / 10,
      );
      for (let i = 0; i < count; i++) {
        const link = this.links[(i * i + day) % 10];
        const visit = this.visit(
          link,
          [
            "jules@northline.example",
            "mira@meridian.example",
            "",
            "lee@form.example",
          ][(day + i) % 4],
        );
        visit.time = Date.now() - day * days - (i + 1) * 90000;
        visit.pages[1] = 16 + ((day + i) % 42);
        if ((day + i) % 4) visit.pages[2] = 24 + i;
        if ((day + i) % 3 === 0) visit.pages[3] = 12 + i;
      }
    }
  }
  doc(id: string) {
    const d = this.docs.find((x) => x.id === id);
    if (!d) throw new NotFoundException();
    return d;
  }
  link(id: string) {
    const l = this.links.find((x) => x.id === id);
    if (!l) throw new NotFoundException();
    return l;
  }
  folder(id: string) {
    const f = this.folders.find((x) => x.id === id);
    if (!f) throw new NotFoundException();
    return f;
  }
  addFolder(name: string, parent = "") {
    if (parent) this.folder(parent);
    const folder = {
      id: randomUUID(),
      name: field(name, "folder name"),
      parent,
    };
    this.folders.push(folder);
    return folder;
  }

  renameFolder(id: string, name: string) {
    this.folder(id).name = field(name, "folder name");
  }

  removeFolder(id: string) {
    this.folder(id);
    if (
      this.docs.some((doc) => doc.folder === id) ||
      this.folders.some((folder) => folder.parent === id)
    )
      throw new BadRequestException("Empty this folder first.");
    this.folders = this.folders.filter((folder) => folder.id !== id);
  }

  state(l: Share) {
    return l.revoked
      ? "Revoked"
      : l.expires && l.expires < new Date().toISOString().slice(0, 10)
        ? "Expired"
        : "Active";
  }
  saveDoc(id: string | null, b: Record<string, string>) {
    const d = id
      ? this.doc(id)
      : {
          id: randomUUID(),
          name: "",
          folder: "",
          cover: 0,
          created: Date.now(),
        };
    const name = field(b.name ?? d.name, "document name");
    const folder = b.folder ?? d.folder;
    if (folder) this.folder(folder);
    Object.assign(d, { name, folder });
    if (!id) this.docs.unshift(d);
    return d;
  }
  deleteDoc(id: string) {
    this.doc(id);
    this.docs = this.docs.filter((x) => x.id !== id);
    this.links.filter((l) => l.doc === id).forEach((l) => (l.revoked = true));
  }
  saveLink(d: DocumentItem, b: Record<string, string>, existing?: Share) {
    const name = field(b.name, "link name");
    const expires =
      b.expire === "on" ? field(b.expires, "expiration date") : "";
    if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires))
      throw new BadRequestException("Choose a date.");
    let secret = existing?.secret || "";
    if (b.protect === "on" && (b.password || !secret)) {
      const password = field(b.password, "demo passphrase", 128);
      const salt = randomBytes(16).toString("hex");
      secret = salt + "." + scryptSync(password, salt, 32).toString("hex");
    }
    if (b.protect !== "on") secret = "";
    const l =
      existing ??
      ({
        id: randomUUID(),
        token: randomUUID(),
        doc: d.id,
        revoked: false,
        revision: 0,
      } as Share);
    Object.assign(l, {
      name,
      expires,
      secret,
      download: b.download === "on",
      email: b.email === "on",
      revision: l.revision + 1,
    });
    if (!existing) this.links.unshift(l);
    return l;
  }
  matches(l: Share, password: string) {
    if (!l.secret) return true;
    const [salt, hash] = l.secret.split(".");
    return (
      typeof password === "string" &&
      password.length <= 128 &&
      timingSafeEqual(scryptSync(password, salt, 32), Buffer.from(hash, "hex"))
    );
  }
  visit(l: Share, email: string, session?: { id: string; startedAt: Date }) {
    const v: Visit = {
      id: session?.id ?? randomUUID(),
      doc: l.doc,
      link: l.id,
      email,
      time: session?.startedAt.getTime() ?? Date.now(),
      pages: {},
      downloads: 0,
    };
    this.visits.push(v);
    return v;
  }
  report(range: number, doc?: string, link?: string) {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const start = midnight.getTime() - (range - 1) * days;
    const visits = this.visits
      .filter(
        (v) =>
          v.time >= start &&
          (!doc || v.doc === doc) &&
          (!link || v.link === link),
      )
      .sort((a, b) => b.time - a.time);
    const series = Array.from({ length: range }, (_, i) => ({
      label: new Date(start + i * days).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
      views: 0,
      sessions: 0,
    }));
    let seconds = 0,
      observed = 0,
      views = 0;
    const counts = new Map<string, number>();
    const pageTime = Array<number>(
      doc ? (this.docs.find((d) => d.id === doc)?.pages ?? 3) : 3,
    ).fill(0);
    let possiblePages = 0;
    for (const v of visits) {
      const pages = Object.entries(v.pages);
      possiblePages += this.docs.find((d) => d.id === v.doc)?.pages ?? 3;
      observed += pages.length;
      views += pages.length;
      for (const [p, t] of pages) {
        seconds += t;
        pageTime[+p - 1] = (pageTime[+p - 1] ?? 0) + t;
      }
      const bucket = series[Math.floor((v.time - start) / days)];
      if (bucket) {
        bucket.sessions++;
        bucket.views += pages.length;
      }
      counts.set(v.doc, (counts.get(v.doc) || 0) + pages.length);
    }
    return {
      visits,
      series,
      views,
      pageTime,
      average: Math.round(seconds / (visits.length || 1)),
      completion: Math.round((100 * observed) / (possiblePages || 1)),
      ranked: this.docs
        .map((doc) => ({ doc, views: counts.get(doc.id) || 0 }))
        .sort((a, b) => b.views - a.views),
    };
  }
}
