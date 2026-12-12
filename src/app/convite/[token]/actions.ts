"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAuth } from "@/server/auth/auth";
import { acceptInvitation } from "@/server/services/invitations";
import { runAction, str, type ActionResult } from "@/server/action";
import { COMPANY_COOKIE, getSession } from "@/server/session";
import { invalid } from "@/server/errors";

const schema = z.object({
  name: z.string().trim().min(2, "Informe seu nome").max(100),
  password: z.string().min(10, "A senha precisa ter pelo menos 10 caracteres").max(128),
  confirm: z.string(),
});

export async function acceptNewAccountAction(token: string, _prev: unknown, fd: FormData): Promise<ActionResult> {
  let target: string | null = null;
  const res = await runAction(async () => {
    const input = schema.parse({ name: str(fd, "name"), password: str(fd, "password"), confirm: str(fd, "confirm") });
    if (input.password !== input.confirm) throw invalid("As senhas não conferem.");
    const accepted = await acceptInvitation(token, { newAccount: { name: input.name, password: input.password } });
    await getAuth().api.signInEmail({ body: { email: accepted.email, password: input.password }, headers: await headers() });
    (await cookies()).set(COMPANY_COOKIE, accepted.companyId, { httpOnly: true, sameSite: "lax", path: "/" });
    target = "/app/hoje";
  });
  if (target) redirect(target);
  return res as ActionResult;
}

export async function acceptExistingAction(token: string, _prev: unknown): Promise<ActionResult> {
  let target: string | null = null;
  const res = await runAction(async () => {
    const s = await getSession();
    if (!s) throw invalid("Entre com sua conta primeiro.");
    const accepted = await acceptInvitation(token, { existingUserId: s.user.id });
    (await cookies()).set(COMPANY_COOKIE, accepted.companyId, { httpOnly: true, sameSite: "lax", path: "/" });
    target = "/app/hoje";
  });
  if (target) redirect(target);
  return res as ActionResult;
}
