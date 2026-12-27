import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ViewerGrant } from "@prisma/client";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { ResendService } from "../infrastructure/email/resend.service";
import type { Visit } from "./engagement-report";

export const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
type DocumentInfo = { id: string; workspaceId: string; pages: number | null };
type Interval = {
  eventId: string;
  page: number;
  startMs: number;
  endMs: number;
};

function intervals(input: unknown, pages: number, age: number): Interval[] {
  if (!Array.isArray(input) || !input.length || input.length > 24)
    throw new BadRequestException("Invalid event batch.");
  for (const e of input) {
    if (
      !e ||
      typeof e.eventId !== "string" ||
      !uuidPattern.test(e.eventId) ||
      !Number.isInteger(e.page) ||
      e.page < 1 ||
      e.page > pages ||
      !Number.isInteger(e.startMs) ||
      !Number.isInteger(e.endMs) ||
      e.startMs < 0 ||
      e.endMs < e.startMs ||
      e.endMs - e.startMs > 15000 ||
      e.endMs > age + 1500 ||
      e.endMs > 86400000
    )
      throw new BadRequestException("Invalid page interval.");
  }
  return input;
}

export function pageEvents(
  session: { startedAt: Date },
  pages: number,
  body: { events?: unknown; page?: number; seconds?: number },
) {
  const age = Math.max(0, Date.now() - session.startedAt.getTime());
  // Clients opened before deployment send one receipt-timed heartbeat.
  const seconds = body.seconds;
  const legacy =
    body.events === undefined &&
    typeof seconds === "number" &&
    Number.isFinite(seconds) &&
    seconds >= 0;
  return intervals(
    legacy
      ? [
          {
            eventId: randomUUID(),
            page: body.page,
            startMs: Math.max(
              0,
              age - Math.round(Math.min(15, seconds) * 1000),
            ),
            endMs: age,
          },
        ]
      : body.events,
    pages,
    age,
  );
}

@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly mail: ResendService,
  ) {}

  async open(
    grant: ViewerGrant,
    doc: DocumentInfo,
    linkId: string,
    requestId?: unknown,
  ) {
    const id = requestId ?? randomUUID();
    if (typeof id !== "string" || !uuidPattern.test(id))
      throw new BadRequestException("Invalid session identifier.");
    const created = await this.db.$transaction(async (tx) => {
      const result = await tx.viewerSession.createMany({
        data: { id, grantDigest: grant.digest },
        skipDuplicates: true,
      });
      if (!result.count) {
        if (
          !(await tx.viewerSession.findFirst({
            where: { id, grantDigest: grant.digest },
          }))
        )
          throw new ForbiddenException();
        return false;
      }
      const session = await tx.viewerSession.findUniqueOrThrow({
        where: { id },
      });
      await tx.analyticsVisit.create({
        data: {
          id,
          startedAt: session.startedAt,
          workspaceId: doc.workspaceId,
          documentId: doc.id,
          linkId,
          email: grant.email,
          pageCount: doc.pages ?? 1,
        },
      });
      return true;
    });
    if (created)
      void this.notify(doc).catch(() =>
        this.logger.warn("Document opening notification unavailable."),
      );
    return { id };
  }

  private async notify(doc: DocumentInfo) {
    if (!process.env.RESEND_API_KEY) return;
    const day = new Date();
    day.setUTCHours(0, 0, 0, 0);
    const where = {
      id: doc.id,
      workspaceId: doc.workspaceId,
      status: "READY" as const,
      user: {
        emailVerifiedAt: { not: null },
        memberships: { some: { workspaceId: doc.workspaceId } },
      },
    };
    const recipient = await this.db.document.findFirst({
      where,
      select: { name: true, user: { select: { email: true } } },
    });
    if (!recipient) return;
    const claim = await this.db.document.updateMany({
      where: {
        ...where,
        user: { ...where.user, email: recipient.user.email },
        OR: [{ lastOpenNoticeDay: null }, { lastOpenNoticeDay: { lt: day } }],
      },
      data: { lastOpenNoticeDay: day },
    });
    if (!claim.count) return;
    if (
      !(await this.mail.sendDocumentOpened(
        recipient.user.email,
        recipient.name,
        doc.workspaceId,
        doc.id,
        day.toISOString().slice(0, 10),
      ))
    )
      await this.db.document.updateMany({
        where: { id: doc.id, lastOpenNoticeDay: day },
        data: { lastOpenNoticeDay: null },
      });
  }

  async record(
    session: { id: string; startedAt: Date },
    pages: number,
    body: { events?: unknown; page?: number; seconds?: number },
  ) {
    const batch = pageEvents(session, pages, body);
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "AnalyticsVisit" WHERE id=${session.id}::uuid FOR UPDATE`;
      for (const event of batch) {
        const { eventId, page, startMs, endMs } = event;
        const overlaps = await tx.pageInterval.findMany({
          where: {
            visitId: session.id,
            startMs: { lt: endMs },
            endMs: { gt: startMs },
          },
          select: { startMs: true, endMs: true },
          orderBy: { startMs: "asc" },
        });
        let cursor = startMs,
          creditedMs = 0;
        for (const prior of overlaps) {
          creditedMs += Math.max(0, prior.startMs - cursor);
          cursor = Math.max(cursor, prior.endMs);
        }
        creditedMs += Math.max(0, endMs - cursor);
        await tx.pageInterval.createMany({
          data: {
            visitId: session.id,
            eventId,
            page,
            startMs,
            endMs,
            creditedMs,
          },
          skipDuplicates: true,
        });
      }
    });
  }

  download(doc: DocumentInfo, linkId: string, visitId?: string) {
    return this.db.analyticsDownload.create({
      data: {
        workspaceId: doc.workspaceId,
        documentId: doc.id,
        linkId,
        visitId,
      },
    });
  }
  async history(workspaceId: string, detailId?: string) {
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - 89);
    const where = {
      workspaceId,
      OR: [
        { startedAt: { gte: since } },
        ...(detailId && uuidPattern.test(detailId) ? [{ id: detailId }] : []),
      ],
    };
    const [sessions, totals, downloads] = await Promise.all([
      this.db.analyticsVisit.findMany({ where }),
      this.db.pageInterval.groupBy({
        by: ["visitId", "page"],
        where: { visit: where },
        _sum: { creditedMs: true },
      }),
      this.db.analyticsDownload.findMany({
        where: {
          workspaceId,
          OR: [
            { createdAt: { gte: since } },
            ...(detailId && uuidPattern.test(detailId)
              ? [{ visitId: detailId }]
              : []),
          ],
        },
        select: {
          documentId: true,
          linkId: true,
          createdAt: true,
          visitId: true,
        },
      }),
    ]);
    const visits = new Map<string, Visit>(
      sessions.map((s) => [
        s.id,
        {
          id: s.id,
          time: s.startedAt.getTime(),
          email: s.email,
          doc: s.documentId,
          link: s.linkId,
          pageCount: s.pageCount,
          pages: {},
          downloads: 0,
        },
      ]),
    );
    for (const row of totals) {
      const visit = visits.get(row.visitId);
      if (visit) visit.pages[row.page] = (row._sum.creditedMs ?? 0) / 1000;
    }
    for (const row of downloads) {
      const visit = row.visitId && visits.get(row.visitId);
      if (visit) visit.downloads++;
    }
    return {
      visits: [...visits.values()],
      downloads: downloads.map((d) => ({
        doc: d.documentId,
        link: d.linkId,
        time: d.createdAt.getTime(),
      })),
    };
  }
}
