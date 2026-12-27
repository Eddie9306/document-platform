import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { ResendService } from "../infrastructure/email/resend.service";
import {
  emailAddress,
  type WorkspaceAccess,
} from "../identity/identity.service";

import { seatCapacity } from "../billing/plans";
import { lockWorkspace, checkQuota } from "../billing/workspace-usage";

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
function active(token: unknown) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return null;
  return { digest: digest(token), expiresAt: { gt: new Date() } };
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly mail: ResendService,
  ) {}

  list(workspaceId: string) {
    return this.db.invitation.findMany({
      where: { workspaceId, expiresAt: { gt: new Date() } },
      select: { email: true, role: true },
      orderBy: { email: "asc" },
    });
  }

  async issue(access: WorkspaceAccess, input: unknown, role: unknown) {
    if (access.role === "Member" || !access.user.emailVerifiedAt)
      throw new ForbiddenException(
        "A verified workspace administrator is required.",
      );
    if (role !== "Member" && role !== "Admin")
      throw new BadRequestException("Choose a valid role.");
    if (role === "Admin" && access.role !== "Owner")
      throw new ForbiddenException();
    const email = emailAddress(input);
    const workspaceId = access.workspace.id;
    const token = randomBytes(32).toString("hex");
    const data = {
      workspaceId,
      email,
      role,
      invitedBy: access.user.id,
      digest: digest(token),
      expiresAt: new Date(Date.now() + 7 * 86400000),
    } as const;
    await this.db.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      if (
        await tx.membership.findFirst({
          where: { workspaceId, user: { email } },
        })
      )
        throw new ConflictException("This account is already a member.");
      await tx.invitation.deleteMany({
        where: { workspaceId, email, expiresAt: { lte: new Date() } },
      });
      const result = await tx.invitation.createMany({
        data,
        skipDuplicates: true,
      });
      if (!result.count)
        throw new ConflictException(
          "An invitation is already pending for this address.",
        );
    });
    if (
      !(await this.mail.sendInvitation(email, access.workspace.name, token))
    ) {
      await this.db.invitation.deleteMany({ where: { digest: data.digest } });
      throw new ServiceUnavailableException(
        "Invitation email could not be sent. Check the email configuration and try again.",
      );
    }
  }

  async cancel(access: WorkspaceAccess, input: unknown) {
    if (access.role === "Member") throw new ForbiddenException();
    const result = await this.db.invitation.deleteMany({
      where: {
        workspaceId: access.workspace.id,
        email: emailAddress(input),
        ...(access.role === "Admin" ? { role: "Member" } : {}),
      },
    });
    if (!result.count) throw new NotFoundException();
  }

  async lookup(token: unknown) {
    const where = active(token);
    return (
      where &&
      this.db.invitation.findFirst({
        where,
        select: {
          workspaceId: true,
          workspace: { select: { name: true } },
          email: true,
          role: true,
        },
      })
    );
  }

  async accept(token: unknown, userId: string) {
    const invitation = await this.lookup(token);
    if (!invitation) return null;
    const { workspaceId, email, role } = invitation;
    return this.db.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      const accounts = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM "User" WHERE id = ${userId}::uuid AND email = ${email} AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
      if (!accounts.length)
        throw new ForbiddenException(
          "Use the verified account for the invited address.",
        );
      const where = active(token);
      if (!where || !(await tx.invitation.deleteMany({ where })).count)
        return null;
      if (
        !(await tx.membership.findUnique({
          where: { workspaceId_userId: { workspaceId, userId } },
        }))
      ) {
        const ws = await tx.workspace.findUniqueOrThrow({
          where: { id: workspaceId },
          select: { plan: true, additionalSeats: true },
        });
        checkQuota(
          "seats",
          await tx.membership.count({ where: { workspaceId } }),
          seatCapacity(ws.plan, ws.additionalSeats),
          1,
        );
      }
      await tx.membership.createMany({
        data: { workspaceId, userId, role },
        skipDuplicates: true,
      });
      return workspaceId;
    });
  }
}
