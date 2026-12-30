import { ConflictException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { MiB } from "./plans";

export const reservationLifetime = 10 * 60_000;
export function lockWorkspace(tx: Prisma.TransactionClient, id: string) {
  return tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${id}::uuid FOR UPDATE`;
}

export async function documentUsage(
  db: Prisma.TransactionClient,
  workspaceId: string,
) {
  // Keep bytes charged for every retained record until its object prefix is purged.
  const since = new Date(Date.now() - reservationLifetime);
  const [row] = await db.$queryRaw<{ documents: bigint; storage: bigint }[]>`
    SELECT COUNT(*) FILTER (WHERE status <> 'DELETED' AND (status <> 'UPLOADING' OR "createdAt" > ${since})) AS documents,
           COALESCE(SUM(size),0) AS storage
    FROM "Document" WHERE "workspaceId" = ${workspaceId}::uuid`;
  return { documents: Number(row.documents), storage: Number(row.storage) };
}

export function checkQuota(
  resource:
    | "documents"
    | "storage"
    | "fileSize"
    | "seats"
    | "rooms"
    | "requests",
  used: number,
  limit: number,
  requested: number,
) {
  if (requested <= limit - used) return;
  const bytes = resource === "storage" || resource === "fileSize";
  const unit = (n: number) =>
    bytes
      ? (n / MiB).toLocaleString("en-US", { maximumFractionDigits: 3 }) + " MiB"
      : String(n);
  const action =
    resource === "fileSize"
      ? "Choose a smaller file."
      : resource === "seats"
        ? "Contact the workspace owner about seat capacity."
        : resource === "rooms"
          ? "Archive an active room to free capacity."
          : resource === "requests"
            ? "Close an open request to free capacity."
            : "Free capacity in this workspace before uploading.";
  throw new ConflictException({
    code: "QUOTA_EXCEEDED",
    resource,
    used,
    limit,
    requested,
    message: `Workspace ${resource} limit: ${unit(used)} used of ${unit(limit)}, ${unit(requested)} requested. ${action}`,
  });
}
