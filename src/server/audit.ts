import type { TenantContext } from "./context";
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

/** Uma ação do apoio da plataforma só aparece na auditoria da plataforma. */
export async function auditTenant(
  conn: DbOrTx,
  ctx: TenantContext,
  entry: Omit<Parameters<typeof audit>[1], "scope" | "actorUserId" | "companyId">,
) {
  return audit(conn, {
    ...entry,
    scope: ctx.supportSessionId ? "platform" : "tenant",
    actorUserId: ctx.userId,
    companyId: ctx.companyId,
    metadata: ctx.supportSessionId
      ? { ...entry.metadata, supportSessionId: ctx.supportSessionId }
      : entry.metadata,
  });
}
