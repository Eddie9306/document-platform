import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isEmail } from "class-validator";
import { randomBytes } from "node:crypto";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { hashPassword } from "../identity/password";
import { field } from "../shared/field";
import { linkView } from "./share-link-view";

export const sampleToken = "northline-preview";
function expiration(input: unknown) {
  if (typeof input !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input))
    throw new BadRequestException("Choose a valid expiration date.");
  const date = new Date(input + "T00:00:00Z");
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(input))
    throw new BadRequestException("Choose a valid expiration date.");
  return date;
}
@Injectable()
export class SharingService {
  constructor(private readonly db: PrismaService) {}
  private async settings(
    body: Record<string, string>,
    currentHash: string | null = null,
    wasRestricted = false,
  ) {
    const audience =
      body.audience ??
      (wasRestricted ? null : body.email === "on" ? "collect" : "open");
    if (
      audience !== "open" &&
      audience !== "collect" &&
      audience !== "restricted"
    )
      throw new BadRequestException("Choose a recipient access option.");
    let allowedEmails: string[] = [];
    if (audience === "restricted") {
      if (
        typeof body.allowedEmails !== "string" ||
        body.allowedEmails.length > 13000
      )
        throw new BadRequestException(
          "Enter up to 50 authorized email addresses.",
        );
      allowedEmails = [
        ...new Set(
          body.allowedEmails
            .split(/[,;\n]/)
            .map((value) => value.trim().toLowerCase())
            .filter(Boolean),
        ),
      ];
      if (
        !allowedEmails.length ||
        allowedEmails.length > 50 ||
        allowedEmails.some((email) => email.length > 254 || !isEmail(email))
      )
        throw new BadRequestException(
          "Enter between 1 and 50 valid email addresses.",
        );
    }
    const name = field(body.name, "link name");
    const expires = body.expire === "on" ? expiration(body.expires) : null;
    let passwordHash = null;
    if (body.protect === "on") {
      if (!body.password && currentHash) passwordHash = currentHash;
      else {
        if (
          typeof body.password !== "string" ||
          !body.password.trim() ||
          body.password.length > 128
        )
          throw new BadRequestException(
            "Enter a passphrase of up to 128 characters.",
          );
        passwordHash = await hashPassword(body.password);
      }
    }
    return {
      name,
      expires,
      passwordHash,
      allowedEmails,
      requireEmail: audience !== "open",
      allowDownload: body.download === "on",
    };
  }
  async create(
    workspaceId: string,
    documentId: string,
    body: Record<string, string>,
  ) {
    const doc = await this.db.document.findFirst({
      where: { id: documentId, workspaceId, status: "READY" },
      select: { id: true },
    });
    if (!doc) throw new NotFoundException();
    await this.db.shareLink.create({
      data: {
        documentId,
        token: randomBytes(32).toString("hex"),
        ...(await this.settings(body)),
      },
    });
  }
  async update(workspaceId: string, id: string, body: Record<string, string>) {
    const where = { id, document: { workspaceId, status: "READY" as const } };
    const link = await this.db.shareLink.findFirst({ where });
    if (!link) throw new NotFoundException();
    const saved = await this.db.shareLink.updateMany({
      where: { ...where, revision: link.revision, revoked: false },
      data: {
        ...(await this.settings(
          body,
          link.passwordHash,
          link.allowedEmails.length > 0,
        )),
        revision: { increment: 1 },
      },
    });
    if (!saved.count)
      throw new ConflictException("This link has changed. Refresh the page.");
  }
  async revoke(workspaceId: string, id: string) {
    const changed = await this.db.shareLink.updateMany({
      where: { id, document: { workspaceId } },
      data: { revoked: true },
    });
    if (!changed.count) throw new NotFoundException();
  }
  async active(token: string) {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new NotFoundException();
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const row = await this.db.shareLink.findFirst({
      where: {
        token,
        revoked: false,
        OR: [{ expires: null }, { expires: { gte: today } }],
        document: { status: "READY" },
      },
      include: {
        document: {
          select: { id: true, name: true, workspaceId: true, pages: true },
        },
      },
    });
    if (!row) throw new NotFoundException();
    return {
      link: linkView(row),
      doc: row.document,
      passwordHash: row.passwordHash,
    };
  }
}
