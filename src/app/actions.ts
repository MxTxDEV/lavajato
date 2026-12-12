"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/server/auth/auth";
import { COMPANY_COOKIE, SUPPORT_COOKIE, getSession, listMyCompanies, requireUser } from "@/server/session";
import { usesHttps } from "@/server/env";
import { endSupportSession } from "@/server/services/support";

export async function signOutAction() {
  const jar = await cookies();
  const supportId = jar.get(SUPPORT_COOKIE)?.value;
  const s = await getSession();
  if (supportId && s) await endSupportSession(s.user.id, supportId);
  await getAuth().api.signOut({ headers: await headers() });
  jar.delete(COMPANY_COOKIE);
  jar.delete(SUPPORT_COOKIE);
  redirect("/entrar");
}

/** Sai do modo suporte e volta para a página do lava-jato no painel da plataforma. */
export async function exitSupportAction() {
  const jar = await cookies();
  const supportId = jar.get(SUPPORT_COOKIE)?.value;
  jar.delete(SUPPORT_COOKIE);
  const s = await getSession();
  const companyId = supportId && s ? await endSupportSession(s.user.id, supportId) : null;
  redirect(companyId ? `/admin/empresas/${companyId}` : "/admin");
}

/** Troca de empresa: só aceita uma empresa em que o usuário tem vínculo ativo. */
export async function switchCompanyAction(fd: FormData) {
  const u = await requireUser();
  const id = String(fd.get("companyId") ?? "");
  const mine = await listMyCompanies(u.id);
  if (mine.some((c) => c.id === id)) {
    (await cookies()).set(COMPANY_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/", secure: usesHttps() });
  }
  redirect("/app/hoje");
}
