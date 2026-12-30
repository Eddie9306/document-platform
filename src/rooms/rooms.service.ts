import {
  BadRequestException,
  Logger,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { entitlements } from "../billing/plans";
import { checkQuota, lockWorkspace } from "../billing/workspace-usage";
import {
  emailAddress,
  type WorkspaceAccess,
} from "../identity/identity.service";
import { tokenDigest } from "../identity/session";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { ResendService } from "../infrastructure/email/resend.service";
import { field } from "../shared/field";

const documents = {
  where: { document: { status: "READY" as const } },
  select: { document: { select: { id: true, name: true } } },
  orderBy: { document: { name: "asc" as const } },
};
export const roomSessionLifetime = 24 * 3600_000;

export function openRoom() {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return {
    archivedAt: null,
    OR: [{ accessEndDate: null }, { accessEndDate: { gte: today } }],
  };
}
const verificationLifetime = 15 * 60_000;
function verification() {
  const key = randomBytes(32).toString("hex");
  return {
    key,
    data: {
      invitationDigest: tokenDigest(key),
      invitationExpiresAt: new Date(Date.now() + verificationLifetime),
    },
  };
}

@Injectable()
export class RoomsService {
  private readonly logger = new Logger(RoomsService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly mail: ResendService,
  ) {}

  list(workspaceId: string) {
    return this.db.clientRoom.findMany({
      where: { workspaceId },
      include: {
        _count: {
          select: { documents: { where: documents.where }, recipients: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async detail(workspaceId: string, id: string) {
    const room = await this.db.clientRoom.findFirst({
      where: { workspaceId, id },
      include: {
        documents,
        recipients: { select: { email: true }, orderBy: { email: "asc" } },
      },
    });
    if (!room) throw new NotFoundException();
    return room;
  }

  async manage(
    tx: Prisma.TransactionClient,
    access: WorkspaceAccess,
    roomId?: string,
  ) {
    const workspaceId = access.workspace.id;
    await lockWorkspace(tx, workspaceId);
    const member = await tx.membership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: access.user.id } },
      select: { role: true },
    });
    if (!member || member.role === "Member") throw new ForbiddenException();
    if (
      roomId &&
      !(await tx.clientRoom.findFirst({
        where: { id: roomId, workspaceId, archivedAt: null },
        select: { id: true },
      }))
    )
      throw new NotFoundException();
    return workspaceId;
  }

  create(access: WorkspaceAccess, input: unknown) {
    const name = field(input, "room name");
    return this.db.$transaction(async (tx) => {
      const workspaceId = await this.manage(tx, access);
      const { plan } = await tx.workspace.findUniqueOrThrow({
        where: { id: workspaceId },
        select: { plan: true },
      });
      const used = await tx.clientRoom.count({
        where: { workspaceId, archivedAt: null },
      });
      checkQuota("rooms", used, entitlements[plan].rooms, 1);
      return tx.clientRoom.create({ data: { workspaceId, name } });
    });
  }

  setAccessEndDate(access: WorkspaceAccess, roomId: string, value: unknown) {
    if (
      typeof value !== "string" ||
      (value && !/^\d{4}-\d{2}-\d{2}$/.test(value))
    )
      throw new BadRequestException("Choose a valid closing date.");
    const date = value ? new Date(value + "T00:00:00Z") : null;
    if (
      date &&
      (!Number.isFinite(+date) ||
        date.toISOString().slice(0, 10) !== value ||
        value.startsWith("0000"))
    )
      throw new BadRequestException("Choose a valid closing date.");
    return this.db.$transaction(async (tx) => {
      const workspaceId = await this.manage(tx, access, roomId);
      await tx.clientRoom.update({
        where: { workspaceId_id: { workspaceId, id: roomId } },
        data: { accessEndDate: date },
      });
    });
  }

  archive(access: WorkspaceAccess, roomId: string) {
    return this.db.$transaction(async (tx) => {
      const workspaceId = await this.manage(tx, access, roomId);
      await tx.clientRoom.update({
        where: { workspaceId_id: { workspaceId, id: roomId } },
        data: { archivedAt: new Date() },
      });
      await tx.documentRequest.updateMany({
        where: { roomId, status: { in: ["DRAFT", "OPEN"] } },
        data: { status: "CANCELED" },
      });
      await tx.roomRecipient.deleteMany({ where: { roomId } });
    });
  }

  changeDocument(
    access: WorkspaceAccess,
    roomId: string,
    documentId: string,
    add: boolean,
  ) {
    return this.db.$transaction(async (tx) => {
      const workspaceId = await this.manage(tx, access, roomId);
      const data = { workspaceId, roomId, documentId };
      if (!add) return tx.roomDocument.deleteMany({ where: data });
      if (
        !(await tx.document.findFirst({
          where: {
            id: documentId,
            workspaceId,
            requestItemId: null,
            status: "READY",
          },
          select: { id: true },
        }))
      )
        throw new NotFoundException();
      return tx.roomDocument.createMany({ data, skipDuplicates: true });
    });
  }

  async invite(access: WorkspaceAccess, roomId: string, input: unknown) {
    if (!access.user.emailVerifiedAt)
      throw new ForbiddenException(
        "Verify your email before inviting a recipient.",
      );
    const email = emailAddress(input);
    const { key, data: invitation } = verification();
    await this.db.$transaction(async (tx) => {
      await this.manage(tx, access, roomId);
      if (
        !(await tx.clientRoom.count({ where: { id: roomId, ...openRoom() } }))
      )
        throw new BadRequestException("Room access has ended.");
      await tx.roomRecipient.upsert({
        where: { roomId_email: { roomId, email } },
        create: { roomId, email, ...invitation },
        update: invitation,
      });
    });
    if (!(await this.mail.sendViewerVerification(email, roomId, key, "room"))) {
      await this.db.roomRecipient.updateMany({
        where: { roomId, email, invitationDigest: invitation.invitationDigest },
        data: { invitationDigest: null, invitationExpiresAt: null },
      });
      throw new ServiceUnavailableException(
        "Invitation delivery failed. Send a new invitation.",
      );
    }
  }

  async requestVerification(roomId: string, input: unknown) {
    const email = emailAddress(input);
    const { key, data } = verification();
    const claimed = await this.db.roomRecipient.updateMany({
      where: {
        roomId,
        email,
        room: openRoom(),
        OR: [
          { invitationExpiresAt: null },
          {
            invitationExpiresAt: {
              lte: new Date(Date.now() + verificationLifetime - 60_000),
            },
          },
        ],
      },
      data,
    });
    if (claimed.count)
      void this.deliverVerification(roomId, email, key).catch(() =>
        this.logger.warn("Room verification delivery unavailable."),
      );
  }

  private async deliverVerification(
    roomId: string,
    email: string,
    key: string,
  ) {
    if (!(await this.mail.sendViewerVerification(email, roomId, key, "room"))) {
      await this.db.roomRecipient.updateMany({
        where: { roomId, email, invitationDigest: tokenDigest(key) },
        data: { invitationDigest: null, invitationExpiresAt: null },
      });
    }
  }

  revoke(access: WorkspaceAccess, roomId: string, input: unknown) {
    const email = emailAddress(input);
    return this.db.$transaction(async (tx) => {
      await this.manage(tx, access, roomId);
      await tx.documentRequest.updateMany({
        where: { roomId, email, status: { in: ["DRAFT", "OPEN"] } },
        data: { status: "CANCELED" },
      });
      return tx.roomRecipient.deleteMany({ where: { roomId, email } });
    });
  }

  async confirm(roomId: string, key: unknown) {
    if (typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key))
      throw new ForbiddenException();
    const token = randomBytes(32).toString("hex");
    const result = await this.db.roomRecipient.updateMany({
      where: {
        roomId,
        room: openRoom(),
        invitationDigest: tokenDigest(key),
        invitationExpiresAt: { gt: new Date() },
      },
      data: {
        invitationDigest: null,
        invitationExpiresAt: null,
        sessionDigest: tokenDigest(token),
        sessionExpiresAt: new Date(Date.now() + roomSessionLifetime),
      },
    });
    if (!result.count)
      throw new ForbiddenException(
        "This invitation is unavailable. Ask for a new invitation.",
      );
    return token;
  }

  private recipient(cookie?: string) {
    const token = cookie?.match(
      /(?:^|;\s*)folio_room=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    if (!token)
      throw new ForbiddenException("Open the invitation sent to your email.");
    return {
      some: {
        sessionDigest: tokenDigest(token),
        sessionExpiresAt: { gt: new Date() },
      },
    };
  }

  async verifiedRecipient(
    db: Prisma.TransactionClient,
    roomId: string,
    cookie?: string,
  ) {
    const grant = await db.roomRecipient.findFirst({
      where: { roomId, room: openRoom(), ...this.recipient(cookie).some },
      select: { grantId: true, room: { select: { workspaceId: true } } },
    });
    if (!grant) throw new ForbiddenException();
    return grant;
  }

  async shared(roomId: string, cookie?: string) {
    const room = await this.db.clientRoom.findFirst({
      where: {
        id: roomId,
        ...openRoom(),
        recipients: this.recipient(cookie),
      },
      select: { name: true, documents },
    });
    if (!room) throw new ForbiddenException();
    return room;
  }

  async sharedDocument(roomId: string, documentId: string, cookie?: string) {
    const ref = await this.db.roomDocument.findFirst({
      where: {
        roomId,
        documentId,
        document: { status: "READY" },
        room: { ...openRoom(), recipients: this.recipient(cookie) },
      },
      select: { workspaceId: true },
    });
    if (!ref) throw new NotFoundException();
    return ref;
  }
}
