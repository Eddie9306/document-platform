import {
  BadRequestException,
  ConflictException,
  Injectable,
  ForbiddenException,
  ServiceUnavailableException,
  NotFoundException,
} from "@nestjs/common";
import { isEmail } from "class-validator";
import { randomBytes } from "node:crypto";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { hashPassword } from "../identity/password";
import { field } from "../shared/field";
import { linkView } from "./share-link-view";

import { ResendService } from "../infrastructure/email/resend.service";
import {
  emailAddress,
  type WorkspaceAccess,
} from "../identity/identity.service";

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
  constructor(
    private readonly db: PrismaService,
    private readonly mail: ResendService,
  ) {}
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
    access: WorkspaceAccess,
    documentId: string,
    body: Record<string, string>,
  ) {
    const workspaceId = access.workspace.id;
    const settings = await this.settings(body);
    return this.db.$transaction(async (tx) => {
      const doc = await tx.document.findFirst({
        where: {
          id: documentId,
          workspaceId,
          requestItemId: null,
          status: "READY",
        },
        select: { id: true },
      });
      if (!doc) throw new NotFoundException();
      const link = await tx.shareLink.create({
        data: {
          documentId,
          token: randomBytes(32).toString("hex"),
          ...settings,
        },
        select: { id: true },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorId: access.user.id,
          action: "SHARE_LINK_CREATED",
          targetId: link.id,
          documentId,
        },
      });
      return link.id;
    });
  }

  async distribution(workspaceId: string, id: string) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const row = await this.db.shareLink.findFirst({
      where: {
        id,
        revoked: false,
        OR: [{ expires: null }, { expires: { gte: today } }],
        document: { workspaceId, status: "READY", requestItemId: null },
      },
      include: { document: { select: { name: true } } },
    });
    if (!row) throw new NotFoundException("This link is unavailable.");
    const url = new URL(
      "/view/" + row.token,
      process.env.PUBLIC_APP_URL || "http://127.0.0.1:3000",
    ).href;
    return {
      sharedLink: linkView(row),
      documentName: row.document.name,
      publicUrl: url,
    };
  }

  async emailLink(access: WorkspaceAccess, id: string, input: unknown) {
    if (!access.user.emailVerifiedAt)
      throw new ForbiddenException(
        "Verify your account email before sending a link.",
      );
    const recipient = emailAddress(input);
    const { sharedLink, publicUrl } = await this.distribution(
      access.workspace.id,
      id,
    );
    if (
      sharedLink.allowedEmails?.length &&
      !sharedLink.allowedEmails.includes(recipient)
    )
      throw new BadRequestException(
        "Choose an email on the link’s recipient list.",
      );
    if (!(await this.mail.sendSharedLink(recipient, publicUrl)))
      throw new ServiceUnavailableException(
        "Email could not be sent. Check your sender configuration or copy the link.",
      );
  }

  async update(
    access: WorkspaceAccess,
    id: string,
    body: Record<string, string>,
  ) {
    const workspaceId = access.workspace.id;
    const where = { id, document: { workspaceId, status: "READY" as const } };
    const link = await this.db.shareLink.findFirst({ where });
    if (!link) throw new NotFoundException();
    const settings = await this.settings(
      body,
      link.passwordHash,
      link.allowedEmails.length > 0,
    );
    // Persist only the categories of edits. Recipient addresses and credentials stay out of audit history.
    const changedFields: string[] = [];
    if (settings.name !== link.name) changedFields.push("Link name");
    if (
      settings.requireEmail !== link.requireEmail ||
      Boolean(settings.allowedEmails.length) !==
        Boolean(link.allowedEmails.length)
    )
      changedFields.push("Recipient access");
    if (
      settings.allowedEmails.length !== link.allowedEmails.length ||
      settings.allowedEmails.some(
        (email) => !link.allowedEmails.includes(email),
      )
    )
      changedFields.push("Authorized recipients");
    if (settings.passwordHash !== link.passwordHash)
      changedFields.push("Passphrase");
    if (settings.expires?.getTime() !== link.expires?.getTime())
      changedFields.push("Expiration");
    if (settings.allowDownload !== link.allowDownload)
      changedFields.push("Downloads");
    await this.db.$transaction(async (tx) => {
      const saved = await tx.shareLink.updateMany({
        where: { ...where, revision: link.revision, revoked: false },
        data: { ...settings, revision: { increment: 1 } },
      });
      if (!saved.count)
        throw new ConflictException("This link has changed. Refresh the page.");
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorId: access.user.id,
          action: "SHARE_LINK_UPDATED",
          targetId: id,
          documentId: link.documentId,
          changedFields,
        },
      });
    });
  }

  async revoke(access: WorkspaceAccess, id: string) {
    const workspaceId = access.workspace.id;
    const where = { id, document: { workspaceId } };
    await this.db.$transaction(async (tx) => {
      const link = await tx.shareLink.findFirst({
        where,
        select: { documentId: true },
      });
      if (!link) throw new NotFoundException();
      const changed = await tx.shareLink.updateMany({
        where: { ...where, revoked: false },
        data: { revoked: true },
      });
      if (changed.count)
        await tx.auditEvent.create({
          data: {
            workspaceId,
            actorId: access.user.id,
            action: "SHARE_LINK_REVOKED",
            targetId: id,
            documentId: link.documentId,
          },
        });
    });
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
