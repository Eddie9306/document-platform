import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from "@nestjs/common";
import { Document, Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { extname } from "node:path";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { field } from "../shared/field";
import { preview } from "./preview";
import { StorageService, uploadLimit, previewLimit } from "./storage.service";

function uuid(value: string) {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value))
    throw new NotFoundException();
  return value;
}
function prefix(doc: Pick<Document, "workspaceId" | "id">) {
  return doc.workspaceId + "/" + doc.id + "/";
}
const cleanupDelay = 10 * 60_000;
@Injectable()
export class DocumentsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly log = new Logger(DocumentsService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  constructor(
    private readonly db: PrismaService,
    private readonly storage: StorageService,
  ) {}
  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      if (!this.running)
        this.running = this.work()
          .catch(() =>
            this.log.error("Document processing temporarily unavailable."),
          )
          .finally(() => {
            this.running = undefined;
          });
    }, 1500);
  }
  async onApplicationShutdown() {
    clearInterval(this.timer);
    await this.running;
  }
  async list(workspaceId: string) {
    const [docs, folders] = await Promise.all([
      this.db.document.findMany({
        where: { workspaceId, status: { notIn: ["DELETED", "UPLOADING"] } },
        select: {
          id: true,
          workspaceId: true,
          folderId: true,
          name: true,
          format: true,
          pages: true,
          status: true,
          error: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      this.db.folder.findMany({
        where: { workspaceId },
        orderBy: { name: "asc" },
      }),
    ]);
    return {
      docs: docs.map((d) => ({
        id: d.id,
        workspaceId,
        name: d.name,

        format: d.format,
        status: d.status,
        pages: d.pages,
        error: d.error,
        folder: d.folderId ?? "",
        created: d.createdAt.getTime(),
        cover: 0,
      })),
      folders: folders.map((f) => ({
        id: f.id,
        name: f.name,
        parent: f.parentId ?? "",
      })),
    };
  }
  private async folder(workspaceId: string, value: unknown) {
    if (value === "" || value === undefined || value === null) return null;
    if (typeof value !== "string") throw new BadRequestException();
    const folder = await this.db.folder.findFirst({
      where: { id: uuid(value), workspaceId },
    });
    if (!folder) throw new NotFoundException();
    return folder.id;
  }
  async addFolder(workspaceId: string, name: string, parent?: string) {
    await this.db.folder.create({
      data: {
        workspaceId,
        name: field(name, "folder name"),
        parentId: await this.folder(workspaceId, parent),
      },
    });
  }
  async renameFolder(workspaceId: string, id: string, name: string) {
    if (
      !(
        await this.db.folder.updateMany({
          where: { id: uuid(id), workspaceId },
          data: { name: field(name, "folder name") },
        })
      ).count
    )
      throw new NotFoundException();
  }
  async removeFolder(workspaceId: string, id: string) {
    try {
      if (
        !(
          await this.db.folder.deleteMany({
            where: { id: uuid(id), workspaceId },
          })
        ).count
      )
        throw new NotFoundException();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      )
        throw new BadRequestException("Empty this folder first.");
      throw error;
    }
  }
  async begin(
    workspaceId: string,
    uploadedBy: string,
    body: { filename?: string; size?: number; folder?: string },
  ) {
    const filename = field(body?.filename, "filename", 255);
    const format = extname(filename).slice(1).toLowerCase();
    if (
      !["pdf", "doc", "docx", "ppt", "pptx"].includes(format) ||
      /[\\/]/.test(filename) ||
      Array.from(filename).some((char) => char.charCodeAt(0) < 32)
    )
      throw new BadRequestException("Choose a PDF, Word or PowerPoint file.");
    const size = body.size;
    if (
      typeof size !== "number" ||
      !Number.isInteger(size) ||
      size < 1 ||
      size > uploadLimit
    )
      throw new BadRequestException("Choose a file up to 20 MiB.");
    const doc = await this.db.document.create({
      data: {
        workspaceId,
        uploadedBy,
        folderId: await this.folder(workspaceId, body.folder),
        name: filename.slice(0, 100),
        filename,
        format,
        size,
      },
    });
    return {
      id: doc.id,
      upload: await this.storage.sign(prefix(doc) + "incoming", size),
    };
  }
  private async find(workspaceId: string, id: string) {
    const doc = await this.db.document.findFirst({
      where: { workspaceId, id: uuid(id), status: { not: "DELETED" } },
    });
    if (!doc) throw new NotFoundException();
    return doc;
  }
  async complete(workspaceId: string, id: string, uploadedBy: string) {
    const doc = await this.find(workspaceId, id);
    if (doc.uploadedBy !== uploadedBy) throw new NotFoundException();
    if (doc.status !== "UPLOADING") return;
    const bytes = await this.storage
      .get(prefix(doc) + "incoming", uploadLimit)
      .catch(() => {
        throw new BadRequestException("Upload the file before completing it.");
      });
    if (bytes.length !== doc.size)
      throw new BadRequestException("File size does not match.");
    // Seal these bytes under a new key; the signed POST can only replace the staging object.
    const key = prefix(doc) + randomUUID() + ".original";
    await this.storage.put(key, bytes);
    const saved = await this.db.document.updateMany({
      where: { id, workspaceId, status: "UPLOADING" },
      data: { originalKey: key, status: "PROCESSING" },
    });
    if (!saved.count) await this.storage.remove(key);
  }
  async edit(workspaceId: string, id: string, b: Record<string, string>) {
    await this.find(workspaceId, id);
    await this.db.document.updateMany({
      where: { workspaceId, id, status: { not: "DELETED" } },
      data: {
        name: b.name === undefined ? undefined : field(b.name, "document name"),
        folderId:
          b.folder === undefined
            ? undefined
            : await this.folder(workspaceId, b.folder),
      },
    });
  }
  async remove(workspaceId: string, id: string) {
    if (
      !(
        await this.db.document.updateMany({
          where: { workspaceId, id: uuid(id), status: { not: "DELETED" } },
          data: {
            status: "DELETED",
            folderId: null,
            leaseUntil: new Date(Date.now() + cleanupDelay),
          },
        })
      ).count
    )
      throw new NotFoundException();
  }
  async retry(workspaceId: string, id: string) {
    if (
      !(
        await this.db.document.updateMany({
          where: { workspaceId, id: uuid(id), status: "FAILED" },
          data: { status: "PROCESSING", leaseUntil: null, error: null },
        })
      ).count
    )
      throw new ConflictException("Only failed previews can be retried.");
  }
  async content(workspaceId: string, id: string) {
    const doc = await this.find(workspaceId, id);
    if (doc.status !== "READY" || !doc.previewKey)
      throw new NotFoundException();
    return this.storage.get(doc.previewKey, previewLimit);
  }
  private async work() {
    const now = new Date();
    const expired = new Date(Date.now() - cleanupDelay);
    const abandoned = await this.db.document.findFirst({
      where: {
        OR: [
          { status: "UPLOADING", createdAt: { lt: expired } },
          { status: "DELETED", leaseUntil: { lte: now } },
        ],
      },
    });
    if (abandoned) {
      const claimed = await this.db.document.updateMany({
        where: {
          id: abandoned.id,
          status: abandoned.status,
          leaseUntil: abandoned.leaseUntil,
        },
        data: {
          status: "DELETED",
          folderId: null,
          leaseUntil: new Date(Date.now() + cleanupDelay),
        },
      });
      if (claimed.count) {
        await this.storage.removePrefix(prefix(abandoned));
        await this.db.document.delete({ where: { id: abandoned.id } });
      }
    }
    const staging = await this.db.document.findFirst({
      where: {
        staged: true,
        createdAt: { lt: expired },
        status: { in: ["PROCESSING", "READY", "FAILED"] },
      },
    });
    if (staging) {
      await this.storage.remove(prefix(staging) + "incoming");
      await this.db.document.updateMany({
        where: { id: staging.id },
        data: { staged: false },
      });
    }
    const available = {
      status: "PROCESSING" as const,
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
    };
    const doc = await this.db.document.findFirst({
      where: available,
      orderBy: { createdAt: "asc" },
    });
    if (!doc?.originalKey) return;
    const leaseUntil = new Date(Date.now() + 180_000);
    const claimed = await this.db.document.updateMany({
      where: { id: doc.id, ...available },
      data: { leaseUntil },
    });
    if (!claimed.count) return;
    const where = { id: doc.id, status: "PROCESSING" as const, leaseUntil };
    try {
      const original = await this.storage.get(doc.originalKey, uploadLimit);
      const result = await preview(original, doc.format);
      const key =
        doc.format === "pdf" ? doc.originalKey : prefix(doc) + "preview.pdf";
      if (doc.format !== "pdf")
        await this.storage.put(key, result.pdf, "application/pdf");
      await this.db.document.updateMany({
        where,
        data: {
          status: "READY",
          pages: result.pages,
          previewKey: key,
          leaseUntil: null,
        },
      });
    } catch {
      await this.db.document.updateMany({
        where,
        data: {
          status: "FAILED",
          leaseUntil: null,
          error:
            "Preview unavailable. Check that the file opens, is not password-protected, and matches its extension.",
        },
      });
    }
  }
}
