import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma, PrismaClient, Role } from "@prisma/client";
import { hash, verify } from "@node-rs/argon2";
import { createHash, randomBytes } from "node:crypto";
import { Request } from "express";
import { field } from "../demo.service";

export const sessionCookie = "folio_session";
export const lifetime = 7 * 86400000;
const hashOptions = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
const publicProfile = { id: true, email: true, name: true } as const;

function emailAddress(value: unknown) {
  const email = field(value, "email address", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new BadRequestException("Enter a valid email address.");
  return email;
}
function tokenDigest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
function credentials() {
  const token = randomBytes(32).toString("hex");
  return {
    token,
    data: {
      digest: tokenDigest(token),
      expiresAt: new Date(Date.now() + lifetime),
    },
  };
}
function cookieDigest(req: Request) {
  const token = req.headers.cookie?.match(
    /(?:^|;\s*)folio_session=([0-9a-f]{64})(?:;|$)/,
  )?.[1];
  return token ? tokenDigest(token) : null;
}
function emailConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  )
    throw new ConflictException("This email address is unavailable.");
  throw error;
}

@Injectable()
export class IdentityService implements OnModuleDestroy {
  private readonly db = new PrismaClient();
  private readonly dummyHash = hash(randomBytes(32), hashOptions);
  async onModuleDestroy() {
    await this.db.$disconnect();
  }
  async register(body: Record<string, unknown>) {
    const name = field(body.name, "name"),
      email = emailAddress(body.email),
      password = body.password;
    if (
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 128
    )
      throw new BadRequestException(
        "Use a password between 12 and 128 characters.",
      );
    const passwordHash = await hash(password, hashOptions),
      session = credentials();
    try {
      const user = await this.db.user.create({
        data: {
          name,
          email,
          passwordHash,
          sessions: { create: session.data },
          memberships: {
            create: {
              role: "Owner",
              workspace: { create: { name: name + "'s workspace" } },
            },
          },
        },
        select: { memberships: { select: { workspaceId: true } } },
      });
      return {
        token: session.token,
        workspace: user.memberships[0].workspaceId,
      };
    } catch (error) {
      emailConflict(error);
    }
  }
  async login(body: Record<string, unknown>) {
    const email = emailAddress(body.email);
    const user = await this.db.user.findUnique({
      where: { email },
      select: {
        id: true,
        passwordHash: true,
        memberships: {
          select: { workspaceId: true },
          orderBy: { createdAt: "asc" },
          take: 1,
        },
      },
    });
    const password = body.password;
    if (
      typeof password !== "string" ||
      password.length > 128 ||
      !(await verify(user?.passwordHash ?? (await this.dummyHash), password)) ||
      !user?.memberships.length
    )
      throw new UnauthorizedException("Email or password is incorrect.");
    const session = credentials();
    await this.db.session.create({
      data: { ...session.data, userId: user.id },
    });
    return { token: session.token, workspace: user.memberships[0].workspaceId };
  }
  async user(req: Request) {
    const digest = cookieDigest(req);
    if (!digest) return null;
    const session = await this.db.session.findFirst({
      where: { digest, expiresAt: { gt: new Date() } },
      select: { user: { select: publicProfile } },
    });
    return session?.user ?? null;
  }
  async logout(req: Request) {
    const digest = cookieDigest(req);
    if (digest) await this.db.session.deleteMany({ where: { digest } });
  }
  async home(req: Request) {
    const user = await this.user(req);
    if (!user) return null;
    return (
      await this.db.membership.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: "asc" },
        select: { workspaceId: true },
      })
    )?.workspaceId;
  }
  async access(req: Request) {
    const user = await this.user(req);
    if (!user) throw new UnauthorizedException();
    const workspaceId = String(req.params.workspace);
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(workspaceId))
      throw new NotFoundException();
    const membership = await this.db.membership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: user.id } },
      select: { role: true, workspace: { select: { id: true, name: true } } },
    });
    if (!membership) throw new NotFoundException();
    return { ...membership, user };
  }
  async members(workspaceId: string) {
    const rows = await this.db.membership.findMany({
      where: { workspaceId },
      select: { role: true, user: { select: publicProfile } },
      orderBy: { createdAt: "asc" },
    });
    return rows.map(({ user, role }) => ({ ...user, role }));
  }
  async settings(access: WorkspaceAccess, body: Record<string, string>) {
    if (body.workspace !== undefined) {
      this.manage(access);
      await this.db.workspace.update({
        where: { id: access.workspace.id },
        data: { name: field(body.workspace, "workspace name") },
      });
    } else {
      const email = emailAddress(body.email),
        name = field(body.name, "name");
      if (email !== access.user.email) {
        const account = await this.db.user.findUniqueOrThrow({
          where: { id: access.user.id },
          select: { passwordHash: true },
        });
        if (
          typeof body.currentPassword !== "string" ||
          body.currentPassword.length > 128 ||
          !(await verify(account.passwordHash, body.currentPassword))
        )
          throw new BadRequestException(
            "Enter your current password to change your email address.",
          );
      }
      try {
        await this.db.user.update({
          where: { id: access.user.id },
          data: { name, email },
        });
      } catch (error) {
        emailConflict(error);
      }
    }
  }
  manage(access: WorkspaceAccess) {
    if (access.role === Role.Member) throw new ForbiddenException();
  }
  async changeMember(access: WorkspaceAccess, userId: string, role?: string) {
    if (access.role !== Role.Owner) throw new ForbiddenException();
    if (role !== undefined && role !== "Member" && role !== "Admin")
      throw new BadRequestException("Choose a valid role.");
    const where = {
      workspaceId: access.workspace.id,
      userId,
      role: { not: Role.Owner },
    };
    const result =
      role === undefined
        ? await this.db.membership.deleteMany({ where })
        : await this.db.membership.updateMany({ where, data: { role } });
    if (!result.count) throw new NotFoundException();
  }
}
export type WorkspaceAccess = Awaited<ReturnType<IdentityService["access"]>>;
