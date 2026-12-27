import { Injectable } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { ResendService } from "../infrastructure/email/resend.service";

const validity = 24 * 60 * 60 * 1000;
function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly db: PrismaService,
    private readonly mail: ResendService,
  ) {}

  async send(userId: string, email: string) {
    const token = randomBytes(32).toString("hex");
    const verificationDigest = digest(token);
    const claimed = await this.db.user.updateMany({
      where: {
        id: userId,
        email,
        emailVerifiedAt: null,
        OR: [
          { verificationIssuedAt: null },
          { verificationIssuedAt: { lte: new Date(Date.now() - 60_000) } },
        ],
      },
      data: { verificationDigest, verificationIssuedAt: new Date() },
    });
    if (!claimed.count)
      return "Check your verification status or try again in a minute.";
    if (await this.mail.sendVerification(email, token))
      return "Verification email sent. Check your inbox.";
    await this.db.user.updateMany({
      where: { id: userId, verificationDigest },
      data: { verificationDigest: null },
    });
    return "Verification email could not be sent. Check the email configuration and retry from Settings in a minute.";
  }

  async confirm(token: unknown) {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
      return false;
    const result = await this.db.user.updateMany({
      where: {
        verificationDigest: digest(token),
        verificationIssuedAt: { gt: new Date(Date.now() - validity) },
        emailVerifiedAt: null,
      },
      data: {
        emailVerifiedAt: new Date(),
        verificationDigest: null,
        verificationIssuedAt: null,
      },
    });
    return result.count === 1;
  }
}
