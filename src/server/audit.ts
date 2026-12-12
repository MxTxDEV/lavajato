import type { DbOrTx } from "./db";
import { auditLogs } from "./db/schema";

export async function audit(
  conn: DbOrTx,
  entry: {
    scope: "platform" | "tenant" | "system";
    action: string;
    actorUserId?: string | null;
    companyId?: string | null;
    targetType?: string;
    targetId?: string;
    metadata?: Record<string, unknown>;
  },
) {
  await conn.insert(auditLogs).values({
    scope: entry.scope,
    action: entry.action,
    actorUserId: entry.actorUserId ?? null,
    companyId: entry.companyId ?? null,
    targetType: entry.targetType,
    targetId: entry.targetId,
    metadata: entry.metadata,
  });
}
