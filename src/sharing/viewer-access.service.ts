import { Injectable } from "@nestjs/common";
import { randomBytes, createHash } from "node:crypto";
import { verify } from "@node-rs/argon2";
import { Request, Response } from "express";
import { PrismaService } from "../infrastructure/database/prisma.service";
import type { Share } from "../demo.service";
import { sampleToken } from "./sharing.service";

const lifetime = 24 * 60 * 60 * 1000;
function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

@Injectable()
export class ViewerAccessService {
  constructor(private readonly db: PrismaService) {}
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
  async issue(response: Response, link: Share, email = "") {
    const token = randomBytes(32).toString("hex");
    await this.db.viewerGrant.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
    await this.db.viewerGrant.create({
      data: {
        digest: digest(token),
        linkId: link.token === sampleToken ? null : link.id,
        revision: link.revision,
        email,
        expiresAt: new Date(Date.now() + lifetime),
      },
    });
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
