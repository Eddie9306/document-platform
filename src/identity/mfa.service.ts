import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { verify as verifyPassword } from "@node-rs/argon2";
import type { AccountMfa, Prisma } from "@prisma/client";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { generateSecret, generateURI, verifySync } from "otplib";
import { toDataURL } from "qrcode";
import { PrismaService } from "../infrastructure/database/prisma.service";
import { credentials, tokenDigest } from "./session";

export const challengeLifetime = 5 * 60_000;
const maxAttempts = 5;
function encryptionKey() {
  const value = process.env.MFA_ENCRYPTION_KEY;
  if (!value || !/^[a-f0-9]{64}$/i.test(value))
    throw new ServiceUnavailableException(
      "Authenticator configuration is unavailable.",
    );
  return Buffer.from(value, "hex");
}
function seal(secret: string, id: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(id));
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
    "base64",
  );
}
function step(factor: AccountMfa, code: unknown) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const data = Buffer.from(factor.encryptedSeed, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    data.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(factor.userId));
  decipher.setAuthTag(data.subarray(12, 28));
  const secret = Buffer.concat([
    decipher.update(data.subarray(28)),
    decipher.final(),
  ]).toString("utf8");
  const result = verifySync({
    secret,
    token: code,
    epochTolerance: 30,
    afterTimeStep: factor.lastStep ?? undefined,
  });
  return result.valid && "timeStep" in result ? result.timeStep : null;
}
function consume(factor: AccountMfa, code: unknown) {
  const lastStep = step(factor, code);
  if (lastStep !== null) return { lastStep };
  if (typeof code !== "string" || !/^[a-f0-9]{20}$/i.test(code)) return null;
  const digest = tokenDigest(code.toLowerCase());
  if (!factor.recoveryDigests.includes(digest)) return null;
  return {
    recoveryDigests: factor.recoveryDigests.filter((item) => item !== digest),
  };
}
@Injectable()
export class MfaService {
  constructor(private readonly db: PrismaService) {}
  async enabled(userId: string) {
    return !!(
      await this.db.accountMfa.findUnique({
        where: { userId },
        select: { enabledAt: true },
      })
    )?.enabledAt;
  }

  recentSecurityEvents(userId: string) {
    return this.db.accountSecurityEvent.findMany({
      where: { userId },
      orderBy: { id: "desc" },
      take: 20,
      select: { action: true, createdAt: true },
    });
  }

  private async lock(tx: Prisma.TransactionClient, userId: string) {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId}::uuid FOR UPDATE`;
  }
  private async session(
    tx: Prisma.TransactionClient,
    userId: string,
    digest: string | null,
  ) {
    await this.lock(tx, userId);
    if (
      !digest ||
      !(await tx.session.findFirst({
        where: { digest, userId, expiresAt: { gt: new Date() } },
        select: { digest: true },
      }))
    )
      throw new ForbiddenException("Sign in again.");
    return digest;
  }
  private async password(userId: string, password: unknown) {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, passwordHash: true },
    });
    if (
      typeof password !== "string" ||
      password.length > 128 ||
      !(await verifyPassword(user.passwordHash, password))
    )
      throw new BadRequestException("Check your current password.");
    return user;
  }

  async begin(userId: string, sessionDigest: string | null, password: unknown) {
    const user = await this.password(userId, password);
    const secret = generateSecret();
    const qr = await toDataURL(
      generateURI({ issuer: "Folio", label: user.email, secret }),
    );
    await this.db.$transaction(async (tx) => {
      const setupSession = await this.session(tx, userId, sessionDigest);
      if ((await tx.accountMfa.findUnique({ where: { userId } }))?.enabledAt)
        throw new ConflictException(
          "Two-step verification is already enabled.",
        );
      const data = {
        encryptedSeed: seal(secret, userId),
        setupSession,
        setupExpiresAt: new Date(Date.now() + 10 * 60_000),
      };
      await tx.accountMfa.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      });
    });
    return { secret, qr };
  }
  async activate(userId: string, digest: string | null, code: unknown) {
    return this.db.$transaction(async (tx) => {
      const current = await this.session(tx, userId, digest);
      const factor = await tx.accountMfa.findUnique({ where: { userId } });
      if (
        !factor ||
        factor.enabledAt ||
        factor.setupSession !== current ||
        !factor.setupExpiresAt ||
        factor.setupExpiresAt <= new Date()
      )
        throw new BadRequestException("Setup has expired. Start again.");
      const lastStep = step(factor, code);
      if (lastStep === null)
        throw new BadRequestException("Check the code in your authenticator.");
      const codes = Array.from({ length: 8 }, () =>
        randomBytes(10).toString("hex"),
      );
      await tx.accountMfa.update({
        where: { userId },
        data: {
          enabledAt: new Date(),
          lastStep,
          setupSession: null,
          setupExpiresAt: null,
          recoveryDigests: codes.map(tokenDigest),
        },
      });
      await tx.session.deleteMany({
        where: { userId, digest: { not: current } },
      });
      await tx.accountSecurityEvent.create({
        data: { userId, action: "MFA_ENABLED" },
      });
      return codes;
    });
  }
  async disable(
    userId: string,
    digest: string | null,
    password: unknown,
    code: unknown,
  ) {
    await this.password(userId, password);
    await this.db.$transaction(async (tx) => {
      const current = await this.session(tx, userId, digest);
      const factor = await tx.accountMfa.findUnique({ where: { userId } });
      const proof = factor?.enabledAt && consume(factor, code);
      if (!proof)
        throw new BadRequestException(
          "Enter a fresh authenticator code or an unused recovery code.",
        );
      if (proof.recoveryDigests)
        await tx.accountSecurityEvent.create({
          data: { userId, action: "RECOVERY_CODE_USED" },
        });
      await tx.accountMfa.delete({ where: { userId } });
      await tx.accountSecurityEvent.create({
        data: { userId, action: "MFA_DISABLED" },
      });
      await tx.session.deleteMany({
        where: { userId, digest: { not: current } },
      });
    });
  }
  // Caller holds the user lock after verifying the account password.
  async challenge(tx: Prisma.TransactionClient, userId: string) {
    const factor = await tx.accountMfa.findUnique({ where: { userId } });
    if (!factor?.enabledAt) return null;
    const active =
      factor.challengeExpiresAt && factor.challengeExpiresAt > new Date();
    if (active && factor.failedAttempts >= maxAttempts)
      throw new HttpException(
        "Too many codes entered. Try again in five minutes.",
        429,
      );
    const token = randomBytes(32).toString("hex");
    await tx.accountMfa.update({
      where: { userId },
      data: {
        challengeDigest: tokenDigest(token),
        ...(active
          ? {}
          : {
              failedAttempts: 0,
              challengeExpiresAt: new Date(Date.now() + challengeLifetime),
            }),
      },
    });
    return token;
  }
  async finish(token: string | undefined, code: unknown) {
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const challengeDigest = tokenDigest(token);
    const pending = await this.db.accountMfa.findUnique({
      where: { challengeDigest },
      select: { userId: true },
    });
    if (!pending) return null;
    const { userId } = pending;
    return this.db.$transaction(async (tx) => {
      await this.lock(tx, userId);
      const factor = await tx.accountMfa.findUnique({ where: { userId } });
      if (
        !factor?.enabledAt ||
        factor.challengeDigest !== challengeDigest ||
        !factor.challengeExpiresAt ||
        factor.challengeExpiresAt <= new Date() ||
        factor.failedAttempts >= maxAttempts
      )
        return null;
      const proof = consume(factor, code);
      if (!proof) {
        await tx.accountMfa.update({
          where: { userId },
          data: { failedAttempts: { increment: 1 } },
        });
        return null;
      }
      const membership = await tx.membership.findFirst({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: { workspaceId: true },
      });
      if (!membership) return null;
      await tx.accountMfa.update({
        where: { userId },
        data: {
          ...proof,
          challengeDigest: null,
          challengeExpiresAt: null,
          failedAttempts: 0,
        },
      });
      if (proof.recoveryDigests)
        await tx.accountSecurityEvent.create({
          data: { userId, action: "RECOVERY_CODE_USED" },
        });
      const session = credentials();
      await tx.session.create({ data: { userId, ...session.data } });
      return { token: session.token, workspace: membership.workspaceId };
    });
  }
}
