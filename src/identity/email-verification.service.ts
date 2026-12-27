import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { ResendService } from "../infrastructure/email/resend.service";

const validity = 24 * 60 * 60 * 1000;
function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
function resendAfter() {
  return { lte: new Date(Date.now() - 60_000) };
}

@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly db: PrismaService,
    private readonly mail: ResendService,
  ) {}

  async requestChange(
    id: string,
    currentEmail: string,
    passwordHash: string,
    email: string,
    name: string,
  ) {
    if (
      await this.db.user.findUnique({ where: { email }, select: { id: true } })
    )
      throw new ConflictException("This email address is unavailable.");
    const token = randomBytes(32).toString("hex");
    const claimed = await this.db.user.updateMany({
      where: {
        id,
        email: currentEmail,
        passwordHash,
        OR: [{ pendingEmail: null }, { verificationIssuedAt: resendAfter() }],
      },
      data: {
        name,
        pendingEmail: email,
        verificationDigest: digest(token),
        verificationIssuedAt: new Date(),
      },
    });
    if (!claimed.count)
      throw new BadRequestException(
        "Refresh Settings and try again in a minute.",
      );
    return this.deliver(id, email, token, true);
  }

  async send(id: string, email: string, pendingEmail: string | null = null) {
    const token = randomBytes(32).toString("hex");
    const claimed = await this.db.user.updateMany({
      where: {
        id,
        email,
        pendingEmail,
        ...(pendingEmail ? {} : { emailVerifiedAt: null }),
        OR: [
          { verificationIssuedAt: null },
          { verificationIssuedAt: resendAfter() },
        ],
      },
      data: {
        verificationDigest: digest(token),
        verificationIssuedAt: new Date(),
      },
    });
    if (!claimed.count)
      return "Check your verification status or try again in a minute.";
    return this.deliver(id, pendingEmail ?? email, token, !!pendingEmail);
  }

  private async deliver(
    id: string,
    email: string,
    token: string,
    change: boolean,
  ) {
    if (await this.mail.sendVerification(email, token, change))
      return "Verification email sent. Check your inbox.";
    await this.db.user.updateMany({
      where: { id, verificationDigest: digest(token) },
      data: { verificationDigest: null },
    });
    return "Verification email could not be sent. Check the email configuration and retry from Settings in a minute.";
  }

  async confirm(token: unknown) {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
      return false;
    const active = {
      verificationDigest: digest(token),
      verificationIssuedAt: { gt: new Date(Date.now() - validity) },
    };
    const account = await this.db.user.findFirst({
      where: active,
      select: { id: true, pendingEmail: true },
    });
    if (!account) return false;
    const { id, pendingEmail } = account;
    try {
      const changed = await this.db.user.updateMany({
        where: { id, pendingEmail, ...active },
        data: {
          emailVerifiedAt: new Date(),
          verificationDigest: null,
          verificationIssuedAt: null,
          ...(pendingEmail
            ? {
                email: pendingEmail,
                pendingEmail: null,
                resetDigest: null,
                resetIssuedAt: null,
              }
            : {}),
        },
      });
      return changed.count === 1;
    } catch (error) {
      // Another account can claim the address while the email is in transit.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        return false;
      throw error;
    }
  }
}
