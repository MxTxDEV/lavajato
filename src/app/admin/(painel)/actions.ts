"use server";

import { AppError } from "@/server/errors";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COMPANY_COOKIE, SUPPORT_COOKIE, getSession, requirePlatformAction } from "@/server/session";
import { usesHttps } from "@/server/env";
import { startSupportSession } from "@/server/services/support";
import { createSuperAdmin } from "@/server/services/super-admin";
import { runAction, str, type ActionResult } from "@/server/action";
import {
  activateCompany,
  createCompany,
  inviteOwner,
  resendInvitation,
  revokeInvitation,
  suspendCompany,
  updateCompany,
} from "@/server/services/platform";

function companyInput(fd: FormData) {
  return {
    name: str(fd, "name"),
    slug: str(fd, "slug"),
    timezone: str(fd, "timezone") || "America/Sao_Paulo",
    contactName: str(fd, "contactName"),
    contactEmail: str(fd, "contactEmail"),
    contactPhone: str(fd, "contactPhone"),
  };
}

export async function createSuperAdminAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requirePlatformAction();
    await createSuperAdmin(ctx, {
      name: str(fd, "name"),
      email: str(fd, "email"),
      password: str(fd, "password"),
      confirmation: str(fd, "confirmation"),
    });
    revalidatePath("/admin/auditoria");
  }, "Super Admin criado. A nova conta pode entrar pelo painel e configurar a verificação em duas etapas.");
}

export async function createCompanyAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  let id: string | null = null;
  const res = await runAction(async () => {
    const ctx = await requirePlatformAction();
    const c = await createCompany(ctx, companyInput(fd));
    id = c.id;
    const ownerEmail = str(fd, "ownerEmail").trim();
    if (ownerEmail) await inviteOwner(ctx, c.id, ownerEmail);
  });
  if (id) redirect(`/admin/empresas/${id}`);
  return res as ActionResult;
}

export async function updateCompanyAction(companyId: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requirePlatformAction();
    await updateCompany(ctx, companyId, companyInput(fd));
    revalidatePath(`/admin/empresas/${companyId}`);
  }, "Dados salvos.");
}

export async function inviteOwnerAction(companyId: string, _p: unknown, fd: FormData): Promise<ActionResult<{ url: string }>> {
  return runAction(async () => {
    const ctx = await requirePlatformAction();
    const r = await inviteOwner(ctx, companyId, str(fd, "email"));
    revalidatePath(`/admin/empresas/${companyId}`);
    return { url: r.url };
  }, "Convite criado. Copie o link e envie ao dono.");
}

export async function resendInviteAction(companyId: string, invitationId: string): Promise<ActionResult<{ url: string }>> {
  return runAction(async () => {
    const ctx = await requirePlatformAction();
    const r = await resendInvitation(ctx, companyId, invitationId);
    // Sem revalidar aqui: a lista recarregada desmontaria o link antes de ser copiado.
    return { url: r.url };
  }, "Novo link gerado. O link anterior deixou de funcionar (recarregue a página para ver a lista atualizada).");
}

export async function revokeInviteAction(companyId: string, invitationId: string): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requirePlatformAction();
    await revokeInvitation(ctx, companyId, invitationId);
    revalidatePath(`/admin/empresas/${companyId}`);
  }, "Convite revogado.");
}

export async function suspendAction(companyId: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requirePlatformAction();
    await suspendCompany(ctx, companyId, str(fd, "reason"));
    revalidatePath(`/admin/empresas/${companyId}`);
  }, "Empresa suspensa. Envios automáticos pendentes foram cancelados.");
}

export async function activateAction(companyId: string): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requirePlatformAction();
    await activateCompany(ctx, companyId);
    revalidatePath(`/admin/empresas/${companyId}`);
  }, "Empresa reativada.");
}

/** Modo suporte acompanha a validade do login, sem janela extra de horário. */
export async function enterSupportAction(companyId: string): Promise<ActionResult> {
  let ok = false;
  const res = await runAction(async () => {
    const ctx = await requirePlatformAction();
    const login = await getSession();
    if (!login) throw new AppError("UNAUTHENTICATED", "Sua sessão expirou. Entre novamente.");
    const s = await startSupportSession(ctx, companyId, new Date(login.session.expiresAt));
    const jar = await cookies();
    jar.set(SUPPORT_COOKIE, s.id, { httpOnly: true, sameSite: "lax", path: "/", secure: usesHttps(), expires: s.expiresAt });
    jar.delete(COMPANY_COOKIE);
    ok = true;
  });
  if (ok) redirect("/app/hoje");
  return res as ActionResult;
}
