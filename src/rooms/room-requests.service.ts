import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { entitlements } from "../billing/plans";
import { checkQuota, reservationLifetime } from "../billing/workspace-usage";
import { DocumentsService } from "../documents/documents.service";
import {
  emailAddress,
  type WorkspaceAccess,
} from "../identity/identity.service";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { field } from "../shared/field";
import { RoomsService } from "./rooms.service";

import { RequestAccessService } from "./request-access.service";

type RecipientScope = string | { publicToken: string };

const items = {
  orderBy: { position: "asc" as const },
  include: {
    documents: {
      where: { status: { not: "DELETED" as const } },
      orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
      take: 1,
      select: {
        id: true,
        filename: true,
        status: true,
        review: true,
        reviewNote: true,
        createdAt: true,
      },
    },
  },
};

@Injectable()
export class RoomRequestsService {
  constructor(
    private readonly db: PrismaService,
    private readonly rooms: RoomsService,
    private readonly files: DocumentsService,
    private readonly accessGrants: RequestAccessService,
  ) {}

  list(access: WorkspaceAccess, roomId: string | null) {
    if (access.role === "Member") throw new ForbiddenException();
    return this.db.documentRequest.findMany({
      where: { roomId, workspaceId: access.workspace.id },
      include: { items },
      orderBy: { createdAt: "desc" },
    });
  }

  detail(access: WorkspaceAccess, id: string) {
    if (access.role === "Member") throw new ForbiddenException();
    return this.db.documentRequest.findFirst({
      where: { workspaceId: access.workspace.id, roomId: null, id },
      include: { items },
    });
  }

  async assigned(roomId: string, cookie?: string) {
    const { grantId } = await this.rooms.verifiedRecipient(
      this.db,
      roomId,
      cookie,
    );
    return this.db.documentRequest.findMany({
      where: {
        roomId,
        grantId,
        accessRevokedAt: null,
        status: { in: ["OPEN", "COMPLETED"] },
      },
      include: { items },
      orderBy: { createdAt: "desc" },
    });
  }

  private async checkCapacity(
    tx: Prisma.TransactionClient,
    workspaceId: string,
  ) {
    const { plan } = await tx.workspace.findUniqueOrThrow({
      where: { id: workspaceId },
      select: { plan: true },
    });
    const used = await tx.documentRequest.count({
      where: { workspaceId, status: "OPEN" },
    });
    checkQuota("requests", used, entitlements[plan].requests, 1);
  }

  async create(
    access: WorkspaceAccess,
    roomId: string | null,
    body: Record<string, unknown>,
  ) {
    const title = field(body.title, "request title");
    const email = emailAddress(body.email);
    const labels = field(body.items, "checklist", 2500)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (labels.length > 20 || labels.some((l) => l.length > 120))
      throw new BadRequestException(
        "Use up to 20 checklist items, each at most 120 characters.",
      );
    const date = body.dueDate;
    const dueDate = date ? new Date(String(date) + "T00:00:00Z") : null;
    if (
      dueDate &&
      (typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(+dueDate) ||
        dueDate.toISOString().slice(0, 10) !== date ||
        date.startsWith("0000"))
    )
      throw new BadRequestException("Choose a valid due date.");
    if (body.action !== "open" && body.action !== "draft")
      throw new BadRequestException("Choose a request status.");
    return this.db.$transaction(async (tx) => {
      const workspaceId = await this.rooms.manage(
        tx,
        access,
        roomId ?? undefined,
      );
      const recipient = roomId
        ? await tx.roomRecipient.findUnique({
            where: { roomId_email: { roomId, email } },
            select: { grantId: true },
          })
        : null;
      if (roomId && !recipient)
        throw new BadRequestException("Choose an invited recipient.");
      if (!roomId && body.action === "open" && !access.user.emailVerifiedAt)
        throw new ForbiddenException(
          "Verify your email before opening a request.",
        );
      if (body.action === "open") await this.checkCapacity(tx, workspaceId);
      return tx.documentRequest.create({
        data: {
          roomId,
          workspaceId,
          email,
          grantId: recipient?.grantId,
          title,
          dueDate,
          status: body.action === "open" ? "OPEN" : "DRAFT",
          items: {
            create: labels.map((label, position) => ({ label, position })),
          },
        },
      });
    });
  }

  async change(
    access: WorkspaceAccess,
    roomId: string | null,
    id: string,
    action: unknown,
  ) {
    if (action !== "open" && action !== "cancel")
      throw new BadRequestException();
    await this.db.$transaction(async (tx) => {
      const workspaceId = await this.rooms.manage(
        tx,
        access,
        action === "cancel" ? undefined : (roomId ?? undefined),
      );
      if (!roomId && action === "open" && !access.user.emailVerifiedAt)
        throw new ForbiddenException(
          "Verify your email before opening a request.",
        );
      if (action === "open") await this.checkCapacity(tx, workspaceId);
      const result = await tx.documentRequest.updateMany({
        where: {
          workspaceId,
          roomId,
          id,
          status: action === "open" ? "DRAFT" : { in: ["DRAFT", "OPEN"] },
        },
        data: { status: action === "open" ? "OPEN" : "CANCELED" },
      });
      if (!result.count)
        throw new ConflictException(
          "Request is no longer available for this action.",
        );
    });
  }

  async publicDetail(publicToken: string, cookie?: string) {
    return this.db.documentRequest.findFirst({
      where: this.accessGrants.session(publicToken, cookie),
      include: { items },
    });
  }

  private async recipientFilter(
    tx: Prisma.TransactionClient,
    scope: RecipientScope,
    cookie?: string,
  ): Promise<Prisma.DocumentRequestWhereInput> {
    if (typeof scope !== "string")
      return this.accessGrants.session(scope.publicToken, cookie);
    const grant = await this.rooms.verifiedRecipient(tx, scope, cookie);
    return { roomId: scope, grantId: grant.grantId, accessRevokedAt: null };
  }
  private async uploadAccess(
    tx: Prisma.TransactionClient,
    scope: RecipientScope,
    itemId: string,
    cookie: string | undefined,
    id?: string,
  ) {
    const recipient = await this.recipientFilter(tx, scope, cookie);
    const item = await tx.requestItem.findFirst({
      where: {
        id: itemId,
        request: { ...recipient, status: "OPEN" },
      },
      include: { documents: items.include.documents },
    });
    if (!item) throw new NotFoundException();
    const latest = item.documents[0];
    if (id) {
      if (latest?.id !== id) throw new NotFoundException();
    } else if (
      latest &&
      latest.review !== "REJECTED" &&
      latest.status !== "FAILED" &&
      !(
        latest.status === "UPLOADING" &&
        +latest.createdAt <= Date.now() - reservationLifetime
      )
    ) {
      throw new ConflictException("This item already has a submission.");
    }
    return item.workspaceId;
  }

  async begin(
    scope: RecipientScope,
    itemId: string,
    cookie: string | undefined,
    body: { filename?: string; size?: number },
  ) {
    const workspaceId = await this.uploadAccess(this.db, scope, itemId, cookie);
    try {
      return await this.files.begin(
        workspaceId,
        null,
        { filename: body.filename, size: body.size },
        {
          itemId,
          authorize: async (tx) => {
            await this.uploadAccess(tx, scope, itemId, cookie);
          },
        },
      );
    } catch (error) {
      if (error instanceof ConflictException) {
        const details = error.getResponse();
        if (
          typeof details === "object" &&
          "code" in details &&
          details.code === "QUOTA_EXCEEDED"
        ) {
          throw new ConflictException(
            "This file exceeds upload capacity. Try a smaller PDF or contact the requester.",
          );
        }
      }
      throw error;
    }
  }
  async complete(
    scope: RecipientScope,
    itemId: string,
    id: string,
    cookie?: string,
  ) {
    const workspaceId = await this.uploadAccess(
      this.db,
      scope,
      itemId,
      cookie,
      id,
    );
    await this.files.complete(workspaceId, id, null, {
      itemId,
      authorize: async (tx) => {
        await this.uploadAccess(tx, scope, itemId, cookie, id);
      },
    });
  }
  async review(
    access: WorkspaceAccess,
    roomId: string | null,
    id: string,
    decision: unknown,
    comment: unknown,
  ) {
    if (decision !== "approve" && decision !== "reject")
      throw new BadRequestException();
    const reviewNote =
      decision === "reject" ? field(comment, "correction note", 500) : null;
    return this.db.$transaction(async (tx) => {
      const workspaceId = await this.rooms.manage(
        tx,
        access,
        roomId ?? undefined,
      );
      const doc = await tx.document.findFirst({
        where: {
          workspaceId,
          id,
          status: "READY",
          review: null,
          requestItem: { request: { roomId, status: "OPEN" } },
        },
        select: { requestItem: { select: { requestId: true } } },
      });
      if (!doc?.requestItem)
        throw new ConflictException("This file is no longer awaiting review.");
      await tx.document.update({
        where: { id },
        data: {
          review: decision === "approve" ? "APPROVED" : "REJECTED",
          reviewNote,
        },
      });
      const requestId = doc.requestItem.requestId;
      if (
        decision === "approve" &&
        !(await tx.requestItem.count({
          where: { requestId, documents: { none: { review: "APPROVED" } } },
        }))
      )
        await tx.documentRequest.update({
          where: { id: requestId },
          data: { status: "COMPLETED" },
        });
      return requestId;
    });
  }
  async staffFile(access: WorkspaceAccess, roomId: string | null, id: string) {
    if (access.role === "Member") throw new ForbiddenException();
    const doc = await this.db.document.findFirst({
      where: {
        workspaceId: access.workspace.id,
        id,
        requestItem: { request: { roomId } },
      },
      select: { requestItemId: true },
    });
    if (!doc?.requestItemId) throw new NotFoundException();
    return this.files.content(access.workspace.id, id, doc.requestItemId);
  }
  async visitorFile(roomId: RecipientScope, id: string, cookie?: string) {
    const recipient = await this.recipientFilter(this.db, roomId, cookie);
    const doc = await this.db.document.findFirst({
      where: {
        id,
        requestItem: {
          request: {
            ...recipient,
            status: { in: ["OPEN", "COMPLETED"] },
          },
        },
      },
      select: { workspaceId: true, requestItemId: true },
    });
    if (!doc?.requestItemId) throw new NotFoundException();
    return this.files.content(doc.workspaceId, id, doc.requestItemId);
  }
}
