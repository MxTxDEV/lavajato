import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getAuth } from "./auth/auth";
import { db } from "./db";
import { companies, memberships, user } from "./db/schema";
import { AppError } from "./errors";
import {
  resolvePlatformContext,
  resolveTenantContext,
  type PlatformContext,
  type TenantContext,
} from "./context";
import { superAdminRequiresMfa } from "./env";
import { resolveSupportContext } from "./services/support";

export const COMPANY_COOKIE = "lj_empresa";
/** Id do modo suporte (Super Admin dentro de um lava-jato). Revalidado a cada requisição. */
export const SUPPORT_COOKIE = "lj_suporte";

export const getSession = cache(async () => {
  const s = await getAuth().api.getSession({ headers: await headers() });
  return s;
});

export async function requireUser() {
  const s = await getSession();
  if (!s) redirect("/entrar");
  const [u] = await db.select().from(user).where(eq(user.id, s.user.id));
  if (!u) redirect("/entrar");
  return u;
}

export async function listMyCompanies(userId: string) {
  return db
    .select({ id: companies.id, name: companies.name, status: companies.status, role: memberships.role })
    .from(memberships)
    .innerJoin(companies, eq(companies.id, memberships.companyId))
    .where(and(eq(memberships.userId, userId), eq(memberships.active, true)))
    .orderBy(companies.name);
}

/**
 * Empresa atual: o cookie só indica a preferência; o acesso é sempre
 * revalidado pelo vínculo ativo (resolveTenantContext).
 */
export const getTenant = cache(async (): Promise<TenantContext | { error: AppError }> => {
  const u = await requireUser();
  if (u.isSuperAdmin) {
    // Super Admin só entra num lava-jato pelo modo suporte, aberto no painel da plataforma.
    const supportId = (await cookies()).get(SUPPORT_COOKIE)?.value;
    if (!supportId) redirect("/admin");
    try {
      return await resolveSupportContext(u.id, supportId);
    } catch (err) {
      if (err instanceof AppError) redirect("/admin");
      throw err;
    }
  }
  const mine = await listMyCompanies(u.id);
  if (mine.length === 0) return { error: new AppError("FORBIDDEN", "Sua conta não está vinculada a nenhum lava-jato.") };
  const preferred = (await cookies()).get(COMPANY_COOKIE)?.value;
  const chosen = mine.find((c) => c.id === preferred) ?? mine[0];
  try {
    return await resolveTenantContext(u.id, chosen.id);
  } catch (err) {
    if (err instanceof AppError) return { error: err };
    throw err;
  }
});

/** Para páginas: redireciona para a tela de bloqueio quando não há acesso. */
export async function requireTenantPage(): Promise<TenantContext> {
  const t = await getTenant();
  if ("error" in t) redirect(`/sem-acesso?motivo=${t.error.code}`);
  return t;
}

/** Para server actions: lança AppError (tratado em runAction). */
export async function requireTenantAction(): Promise<TenantContext> {
  const s = await getSession();
  if (!s) throw new AppError("UNAUTHENTICATED", "Sua sessão expirou. Entre novamente.");
  const t = await getTenant();
  if ("error" in t) throw t.error;
  return t;
}

export async function requirePlatformPage(opts: { allowWithoutMfa?: boolean } = {}): Promise<PlatformContext & { twoFactorEnabled: boolean; email: string; name: string }> {
  const s = await getSession();
  if (!s) redirect("/admin/entrar");
  const [u] = await db.select().from(user).where(eq(user.id, s.user.id));
  if (!u?.isSuperAdmin) redirect("/entrar");
  if (!opts.allowWithoutMfa && superAdminRequiresMfa() && !u.twoFactorEnabled) redirect("/admin/seguranca");
  const ctx = await resolvePlatformContext(u.id);
  return { ...ctx, twoFactorEnabled: !!u.twoFactorEnabled, email: u.email, name: u.name };
}

export async function requirePlatformAction(): Promise<PlatformContext> {
  const s = await getSession();
  if (!s) throw new AppError("UNAUTHENTICATED", "Sua sessão expirou.");
  const [u] = await db.select().from(user).where(eq(user.id, s.user.id));
  if (!u?.isSuperAdmin) throw new AppError("FORBIDDEN", "Acesso restrito ao Super Admin.");
  if (superAdminRequiresMfa() && !u.twoFactorEnabled) throw new AppError("FORBIDDEN", "Ative a verificação em duas etapas.");
  return resolvePlatformContext(u.id);
}
