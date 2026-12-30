import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { ResendService } from "../infrastructure/email/resend.service";
import { availableRequest } from "./request-access.service";

@Injectable()
export class RequestNoticesService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly log = new Logger(RequestNoticesService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  constructor(
    private readonly db: PrismaService,
    private readonly email: ResendService,
  ) {}
  onApplicationBootstrap() {
    if (!process.env.RESEND_API_KEY) return;
    this.timer = setInterval(() => {
      if (!this.running)
        this.running = this.process()
          .catch(() =>
            this.log.warn("Document request notifications unavailable."),
          )
          .finally(() => {
            this.running = undefined;
          });
    }, 60_000);
  }
  async onApplicationShutdown() {
    clearInterval(this.timer);
    await this.running;
  }

  async process() {
    for (const reminder of [false, true]) {
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const where: Prisma.DocumentRequestWhereInput = {
        ...availableRequest(),
        status: "OPEN",
        ...(reminder
          ? {
              reminderAt: null,
              openingNoticeAt: { lt: today },
              dueDate: { lte: today },
              items: {
                some: {
                  documents: {
                    none: {
                      status: { in: ["PROCESSING", "READY"] },
                      OR: [{ review: null }, { review: "APPROVED" }],
                    },
                  },
                },
              },
            }
          : { openingNoticeAt: null }),
      };
      const batch = await this.db.documentRequest.findMany({
        where,
        orderBy: { createdAt: "asc" },
        take: 20,
        select: { id: true, email: true, publicToken: true },
      });
      for (const request of batch) {
        const claim = await this.db.documentRequest.updateMany({
          where: { ...where, id: request.id },
          data: reminder
            ? { reminderAt: new Date() }
            : { openingNoticeAt: new Date() },
        });
        if (
          claim.count &&
          !(await this.email.sendRequestNotice(
            request.email,
            request.publicToken,
            request.id,
            reminder,
          ))
        )
          this.log.warn("Document request email was not delivered.");
      }
    }
  }
}
