import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import type { WorkspaceAccess } from "../identity/identity.service";
import { PrismaService } from "../infrastructure/database/prisma.service";

@Injectable()
export class WorkspaceAuditService {
  constructor(private readonly db: PrismaService) {}
  async list(access: WorkspaceAccess, before: unknown) {
    if (access.role === "Member") throw new ForbiddenException();
    let cursor: bigint | undefined;
    if (before !== undefined) {
      if (
        typeof before !== "string" ||
        !/^[1-9]\d{0,18}$/.test(before) ||
        BigInt(before) > 9223372036854775807n
      )
        throw new BadRequestException("Invalid audit cursor.");
      cursor = BigInt(before);
    }
    const pageSize = 25;
    const rows = await this.db.auditEvent.findMany({
      where: {
        workspaceId: access.workspace.id,
        ...(cursor ? { id: { lt: cursor } } : {}),
      },
      select: {
        id: true,
        createdAt: true,
        action: true,
        targetId: true,
        documentId: true,
        changedFields: true,
        actor: { select: { name: true } },
      },
      orderBy: { id: "desc" },
      take: pageSize + 1,
    });
    const events = rows.slice(0, pageSize);
    return {
      events,
      older: rows.length > pageSize ? events[pageSize - 1].id.toString() : null,
    };
  }
}
