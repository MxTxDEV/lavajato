"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/server/auth/auth";
import { COMPANY_COOKIE, listMyCompanies, requireUser } from "@/server/session";
import { usesHttps } from "@/server/env";

export async function signOutAction() {
  await getAuth().api.signOut({ headers: await headers() });
  (await cookies()).delete(COMPANY_COOKIE);
  redirect("/entrar");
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
