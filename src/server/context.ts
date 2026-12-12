import { and, eq } from "drizzle-orm";
import { db, type DbOrTx } from "./db";
import { companies, memberships, user } from "./db/schema";
import { AppError, forbidden } from "./errors";

export type Role = "owner" | "attendant";

/** Contexto de empresa resolvido no servidor a partir da sessão + vínculo ativo. */
export type TenantContext = {
  kind: "tenant";
  userId: string;
  companyId: string;
  role: Role;
  canCash: boolean;
  timezone: string;
  companyName: string;
  /** Presente quando é o Super Admin dentro do lava-jato (modo suporte). */
  supportSessionId?: string;
};

export type PlatformContext = { kind: "platform"; userId: string };

/**
 * Resolve o contexto de empresa. Nunca confia em companyId vindo do navegador:
 * exige vínculo ativo do usuário com a empresa, e empresa ativa.
 */
export async function resolveTenantContext(userId: string, companyId: string, conn: DbOrTx = db): Promise<TenantContext> {
  const rows = await conn
    .select({
      role: memberships.role,
      canCash: memberships.canCash,
      companyStatus: companies.status,
      timezone: companies.timezone,
      companyName: companies.name,
    })
    .from(memberships)
    .innerJoin(companies, eq(companies.id, memberships.companyId))
    .where(and(eq(memberships.userId, userId), eq(memberships.companyId, companyId), eq(memberships.active, true)))
    .limit(1);
  const row = rows[0];
  if (!row) throw forbidden("Você não tem acesso a esta empresa.");
  if (row.companyStatus !== "active") {
    throw new AppError("SUSPENDED", "Este lava-jato está suspenso. Fale com o suporte da plataforma.");
  }
  return {
    kind: "tenant",
    userId,
    companyId,
    role: row.role,
    canCash: row.role === "owner" || row.canCash,
    timezone: row.timezone,
    companyName: row.companyName,
  };
}

export async function resolvePlatformContext(userId: string, conn: DbOrTx = db): Promise<PlatformContext> {
  const [u] = await conn.select({ isSuperAdmin: user.isSuperAdmin }).from(user).where(eq(user.id, userId)).limit(1);
  if (!u?.isSuperAdmin) throw forbidden("Acesso restrito ao Super Admin.");
  return { kind: "platform", userId };
}

export function assertOwner(ctx: TenantContext) {
  if (ctx.role !== "owner") throw forbidden("Apenas o dono do lava-jato pode fazer isso.");
}

export function assertCash(ctx: TenantContext) {
  if (!ctx.canCash) throw forbidden("Você não tem permissão para o caixa. Peça ao dono.");
}

/** Revalida a empresa dentro de uma transação (protege contra suspensão concorrente). */
export async function assertCompanyActive(conn: DbOrTx, companyId: string) {
  const [c] = await conn.select({ status: companies.status }).from(companies).where(eq(companies.id, companyId));
  if (!c) throw forbidden();
  if (c.status !== "active") throw new AppError("SUSPENDED", "Este lava-jato está suspenso.");
}
