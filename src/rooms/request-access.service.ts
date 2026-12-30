import { ForbiddenException, Injectable, Logger } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { emailAddress } from "../identity/identity.service";
import { tokenDigest } from "../identity/session";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { ResendService } from "../infrastructure/email/resend.service";
import { openRoom, roomSessionLifetime } from "./rooms.service";

export function availableRequest(): Prisma.DocumentRequestWhereInput {
  return {
    status: { in: ["OPEN", "COMPLETED"] },
    accessRevokedAt: null,
    OR: [{ roomId: null }, { room: openRoom() }],
  };
}

@Injectable()
export class RequestAccessService {
  private readonly logger = new Logger(RequestAccessService.name);

  constructor(
    private readonly db: PrismaService,
    private readonly mail: ResendService,
  ) {}

  session(
    publicToken: string,
    cookie?: string,
  ): Prisma.DocumentRequestWhereInput {
    const token = cookie?.match(
      /(?:^|;\s*)folio_request=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    if (!token) throw new ForbiddenException();
    return {
      ...availableRequest(),
      publicToken,
      sessionDigest: tokenDigest(token),
      sessionExpiresAt: { gt: new Date() },
    };
  }

  async send(publicToken: string, input: unknown) {
    const email = emailAddress(input);
    const key = randomBytes(32).toString("hex");
    const verificationDigest = tokenDigest(key);
    const lifetime = 15 * 60_000;
    const result = await this.db.documentRequest.updateMany({
      where: {
        AND: [
          availableRequest(),
          {
            publicToken,
            email,
            OR: [
              { verificationExpiresAt: null },
              {
                verificationExpiresAt: {
                  lte: new Date(Date.now() + lifetime - 60_000),
                },
              },
            ],
          },
        ],
      },
      data: {
        verificationDigest,
        verificationExpiresAt: new Date(Date.now() + lifetime),
      },
    });
    if (result.count)
      void this.deliver(publicToken, email, key).catch(() =>
        this.logger.warn("Request verification delivery unavailable."),
      );
  }

  private async deliver(publicToken: string, email: string, key: string) {
    if (
      !(await this.mail.sendViewerVerification(
        email,
        publicToken,
        key,
        "request",
      ))
    ) {
      await this.db.documentRequest.updateMany({
        where: { publicToken, verificationDigest: tokenDigest(key) },
        data: { verificationDigest: null, verificationExpiresAt: null },
      });
    }
  }

  async confirm(publicToken: string, key: unknown) {
    if (typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key))
      throw new ForbiddenException();
    const token = randomBytes(32).toString("hex");
    const result = await this.db.documentRequest.updateMany({
      where: {
        ...availableRequest(),
        publicToken,
        verificationDigest: tokenDigest(key),
        verificationExpiresAt: { gt: new Date() },
      },
      data: {
        verificationDigest: null,
        verificationExpiresAt: null,
        sessionDigest: tokenDigest(token),
        sessionExpiresAt: new Date(Date.now() + roomSessionLifetime),
      },
    });
    if (!result.count) throw new ForbiddenException();
    return token;
  }
}
