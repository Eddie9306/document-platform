import { ForbiddenException, Injectable, Logger } from "@nestjs/common";
import { randomBytes, createHash } from "node:crypto";
import { verify } from "@node-rs/argon2";
import { Request, Response } from "express";
import { PrismaService } from "../infrastructure/database/prisma.service";
import type { Share } from "../demo.service";
import { sampleToken } from "./sharing.service";

import { ResendService } from "../infrastructure/email/resend.service";
import type { Prisma } from "@prisma/client";

const lifetime = 24 * 60 * 60 * 1000;
function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

@Injectable()
export class ViewerAccessService {
  private readonly logger = new Logger(ViewerAccessService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly mail: ResendService,
  ) {}
  async credentials(
    link: Share,
    passwordHash: string | null,
    body: Record<string, unknown>,
  ) {
    const email =
      link.email && typeof body.email === "string" ? body.email.trim() : "";
    if (
      link.email &&
      (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    )
      return null;
    if (
      passwordHash &&
      (typeof body.password !== "string" ||
        body.password.length > 128 ||
        !(await verify(passwordHash, body.password)))
    )
      return null;
    return { email };
  }
  async requestVerification(link: Share, address: string) {
    const email = address.toLowerCase();
    if (!link.allowedEmails?.includes(email)) return;
    const key = randomBytes(32).toString("hex");
    const issuedAt = new Date();
    const data = {
      linkId: link.id,
      email,
      revision: link.revision,
      digest: digest(key),
      issuedAt,
      expiresAt: new Date(+issuedAt + 15 * 60_000),
    };
    const claimed = await this.db.$transaction(async (tx) => {
      await tx.viewerChallenge.deleteMany({
        where: { expiresAt: { lte: issuedAt } },
      });
      const created = await tx.viewerChallenge.createMany({
        data,
        skipDuplicates: true,
      });
      if (created.count) return true;
      const updated = await tx.viewerChallenge.updateMany({
        where: {
          linkId: link.id,
          email,
          OR: [
            { revision: { lt: link.revision } },
            { issuedAt: { lt: new Date(+issuedAt - 60_000) } },
          ],
        },
        data,
      });
      return updated.count > 0;
    });
    if (claimed)
      void this.deliver(email, link.token, key).catch(() =>
        this.logger.warn("Viewer verification delivery unavailable."),
      );
  }

  private async deliver(email: string, linkToken: string, key: string) {
    if (!(await this.mail.sendViewerVerification(email, linkToken, key)))
      await this.db.viewerChallenge.deleteMany({
        where: { digest: digest(key) },
      });
  }

  async confirm(response: Response, link: Share, key: unknown) {
    if (
      !link.allowedEmails?.length ||
      typeof key !== "string" ||
      !/^[a-f0-9]{64}$/.test(key)
    )
      return false;
    const where = {
      linkId: link.id,
      revision: link.revision,
      digest: digest(key),
      email: { in: link.allowedEmails },
      expiresAt: { gt: new Date() },
    };
    const token = await this.db.$transaction(async (tx) => {
      const row = await tx.viewerChallenge.findFirst({
        where,
        select: { email: true },
      });
      if (!row || !(await tx.viewerChallenge.deleteMany({ where })).count)
        return null;
      return this.createGrant(tx, link, row.email, true);
    });
    if (!token) return false;
    this.cookie(response, link, token);
    return true;
  }

  async issue(response: Response, link: Share, email = "") {
    if (link.allowedEmails?.length) throw new ForbiddenException();
    this.cookie(
      response,
      link,
      await this.createGrant(this.db, link, email, false),
    );
  }

  private async createGrant(
    db: Prisma.TransactionClient,
    link: Share,
    email: string,
    verifiedEmail: boolean,
  ) {
    const token = randomBytes(32).toString("hex");
    await db.viewerGrant.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
    await db.viewerGrant.create({
      data: {
        digest: digest(token),
        linkId: link.token === sampleToken ? null : link.id,
        revision: link.revision,
        email,
        verifiedEmail,
        expiresAt: new Date(Date.now() + lifetime),
      },
    });
    return token;
  }
  private cookie(response: Response, link: Share, token: string) {
    response.cookie("folio_view", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE !== "false",
      path: "/view/" + link.token,
      maxAge: lifetime,
    });
  }
  async grant(req: Request, link: Share) {
    const token = req.headers.cookie?.match(
      /(?:^|;\s*)folio_view=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    if (!token) return null;
    return this.db.viewerGrant.findFirst({
      where: {
        ...(link.allowedEmails?.length
          ? { verifiedEmail: true, email: { in: link.allowedEmails } }
          : {}),
        digest: digest(token),
        linkId: link.token === sampleToken ? null : link.id,
        revision: link.revision,
        expiresAt: { gt: new Date() },
      },
    });
  }
  startSession(grantDigest: string) {
    return this.db.viewerSession.create({ data: { grantDigest } });
  }
  session(grantDigest: string, id?: string) {
    return this.db.viewerSession.findFirst({
      where: { grantDigest, id },
      orderBy: { startedAt: "desc" },
    });
  }
}
