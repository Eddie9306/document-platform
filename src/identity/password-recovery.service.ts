import { Injectable, Logger } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { ResendService } from "../infrastructure/email/resend.service";
import { hashPassword } from "./password";

const lifetime = 30 * 60_000;

function activeLink(token: string) {
  return {
    resetDigest: createHash("sha256").update(token).digest("hex"),
    resetIssuedAt: { gt: new Date(Date.now() - lifetime) },
  };
}

export function isResetToken(token: unknown): token is string {
  return typeof token === "string" && /^[0-9a-f]{64}$/.test(token);
}

@Injectable()
export class PasswordRecoveryService {
  private readonly logger = new Logger(PasswordRecoveryService.name);

  constructor(
    private readonly db: PrismaService,
    private readonly mail: ResendService,
  ) {}

  request(email: string) {
    // The public response is independent of account lookup and provider latency.
    void this.issue(email).catch(() =>
      this.logger.warn("Password recovery request failed."),
    );
  }

  private async issue(email: string) {
    const token = randomBytes(32).toString("hex");
    const { resetDigest } = activeLink(token);
    const result = await this.db.user.updateMany({
      where: {
        email,
        OR: [
          { resetIssuedAt: null },
          { resetIssuedAt: { lt: new Date(Date.now() - 60_000) } },
        ],
      },
      data: { resetDigest, resetIssuedAt: new Date() },
    });
    if (result.count && !(await this.mail.sendReset(email, token))) {
      await this.db.user.updateMany({
        where: { resetDigest },
        data: { resetDigest: null },
      });
    }
  }

  async valid(token: unknown) {
    return (
      isResetToken(token) &&
      !!(await this.db.user.findFirst({
        where: activeLink(token),
        select: { id: true },
      }))
    );
  }

  async reset(token: string, password: string) {
    if (!isResetToken(token)) return false;
    const user = await this.db.user.findFirst({
      where: activeLink(token),
      select: { id: true },
    });
    if (!user) return false;
    const passwordHash = await hashPassword(password);
    return this.db.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: user.id, ...activeLink(token) },
        data: { passwordHash, resetDigest: null, resetIssuedAt: null },
      });
      if (!changed.count) return false;
      await tx.user.updateMany({
        where: { id: user.id, pendingEmail: { not: null } },
        data: {
          pendingEmail: null,
          verificationDigest: null,
          verificationIssuedAt: null,
        },
      });
      await tx.accountMfa.updateMany({
        where: { userId: user.id },
        data: {
          challengeDigest: null,
          challengeExpiresAt: null,
          failedAttempts: 0,
          setupSession: null,
          setupExpiresAt: null,
        },
      });
      await tx.session.deleteMany({ where: { userId: user.id } });
      return true;
    });
  }
}
