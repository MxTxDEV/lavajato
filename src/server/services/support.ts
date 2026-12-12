import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "../db";
import { companies, supportSessions, user } from "../db/schema";
import { audit } from "../audit";
import { AppError, forbidden } from "../errors";
import { superAdminRequiresMfa } from "../env";
import type { PlatformContext, TenantContext } from "../context";

/** Quanto tempo o Super Admin fica dentro do lava-jato antes de precisar entrar de novo. */
export const SUPPORT_TTL_MS = 2 * 60 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Abre o modo suporte: o Super Admin passa a operar o lava-jato com poderes de dono. */
export async function startSupportSession(ctx: PlatformContext, companyId: string) {
  if (!UUID_RE.test(companyId)) throw new AppError("NOT_FOUND", "Lava-jato não encontrado.");
  return db.transaction(async (tx) => {
    const [c] = await tx.select({ id: companies.id, status: companies.status }).from(companies).where(eq(companies.id, companyId));
    if (!c) throw new AppError("NOT_FOUND", "Lava-jato não encontrado.");
    if (c.status !== "active") throw new AppError("SUSPENDED", "Este lava-jato está suspenso. Reative antes de entrar.");
    // Um Super Admin tem no máximo um modo suporte aberto por vez.
    await tx
      .update(supportSessions)
      .set({ endedAt: new Date() })
      .where(and(eq(supportSessions.superAdminUserId, ctx.userId), isNull(supportSessions.endedAt)));
    const [s] = await tx
      .insert(supportSessions)
      .values({ superAdminUserId: ctx.userId, companyId, expiresAt: new Date(Date.now() + SUPPORT_TTL_MS) })
      .returning({ id: supportSessions.id, expiresAt: supportSessions.expiresAt });
    await audit(tx, {
      scope: "platform",
      action: "support.started",
      actorUserId: ctx.userId,
      companyId,
      targetType: "support_session",
      targetId: s.id,
    });
    return s;
  });
}

/** Encerra o modo suporte (idempotente). Devolve o lava-jato para voltar à página dele. */
export async function endSupportSession(userId: string, sessionId: string): Promise<string | null> {
  if (!UUID_RE.test(sessionId)) return null;
  return db.transaction(async (tx) => {
    const [s] = await tx
      .select({ companyId: supportSessions.companyId, endedAt: supportSessions.endedAt })
      .from(supportSessions)
      .where(and(eq(supportSessions.id, sessionId), eq(supportSessions.superAdminUserId, userId)));
    if (!s) return null;
    if (!s.endedAt) {
      await tx.update(supportSessions).set({ endedAt: new Date() }).where(eq(supportSessions.id, sessionId));
      await audit(tx, {
        scope: "platform",
        action: "support.ended",
        actorUserId: userId,
        companyId: s.companyId,
        targetType: "support_session",
        targetId: sessionId,
      });
    }
    return s.companyId;
  });
}

/**
 * Contexto do modo suporte. O id do cookie só é aceito se o registro for deste
 * usuário, estiver aberto e dentro da validade, se o usuário continuar Super
 * Admin (com 2FA quando exigido) e se o lava-jato estiver ativo.
 */
export async function resolveSupportContext(userId: string, sessionId: string): Promise<TenantContext> {
  if (!UUID_RE.test(sessionId)) throw forbidden("O modo suporte terminou.");
  const [row] = await db
    .select({
      companyId: supportSessions.companyId,
      isSuperAdmin: user.isSuperAdmin,
      twoFactorEnabled: user.twoFactorEnabled,
      companyStatus: companies.status,
      timezone: companies.timezone,
      companyName: companies.name,
    })
    .from(supportSessions)
    .innerJoin(user, eq(user.id, supportSessions.superAdminUserId))
    .innerJoin(companies, eq(companies.id, supportSessions.companyId))
    .where(
      and(
        eq(supportSessions.id, sessionId),
        eq(supportSessions.superAdminUserId, userId),
        isNull(supportSessions.endedAt),
        gt(supportSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  if (!row || !row.isSuperAdmin) throw forbidden("O modo suporte terminou. Entre de novo pelo painel da plataforma.");
  if (superAdminRequiresMfa() && !row.twoFactorEnabled) throw forbidden("Ative a verificação em duas etapas.");
  if (row.companyStatus !== "active") throw new AppError("SUSPENDED", "Este lava-jato está suspenso.");
  return {
    kind: "tenant",
    userId,
    companyId: row.companyId,
    role: "owner",
    canCash: true,
    timezone: row.timezone,
    companyName: row.companyName,
    supportSessionId: sessionId,
  };
}
