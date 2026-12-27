import { createHash, randomBytes } from "node:crypto";
import type { Request } from "express";
export const sessionCookie = "folio_session";
export const lifetime = 7 * 86400000;
export function tokenDigest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
export function credentials() {
  const token = randomBytes(32).toString("hex");
  return {
    token,
    data: {
      digest: tokenDigest(token),
      expiresAt: new Date(Date.now() + lifetime),
    },
  };
}
export function cookieDigest(req: Request) {
  const token = req.headers.cookie?.match(
    /(?:^|;\s*)folio_session=([0-9a-f]{64})(?:;|$)/,
  )?.[1];
  return token ? tokenDigest(token) : null;
}
