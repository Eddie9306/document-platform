import type { ShareLink } from "@prisma/client";
import type { Share } from "../demo.service";

export function linkView(row: ShareLink): Share {
  return {
    id: row.id,
    token: row.token,
    doc: row.documentId,
    name: row.name,
    email: row.requireEmail,
    secret: row.passwordHash ? "protected" : "",
    expires: row.expires?.toISOString().slice(0, 10) ?? "",
    download: row.allowDownload,
    revoked: row.revoked,
    revision: row.revision,
  };
}
