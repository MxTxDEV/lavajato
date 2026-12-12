import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { getAuth } from "@/server/auth/auth";
import { db } from "@/server/db";
import { auditLogs, memberships } from "@/server/db/schema";
import { createSuperAdmin } from "@/server/services/super-admin";
import { makeCompanyWithOwner, makeSuperAdmin } from "./helpers";

test("cria um Super Admin que consegue entrar e registra quem o criou", async () => {
  const actor = await makeSuperAdmin();
  const email = `${randomUUID()}@teste.local`;
  const password = "senha-administrativa-123";

  const attempts = await Promise.allSettled([
    createSuperAdmin(actor, { name: "Novo admin", email: email.toUpperCase(), password, confirmation: password }),
    createSuperAdmin(actor, { name: "Novo admin", email, password, confirmation: password }),
  ]);
  expect(attempts.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  expect(attempts.find(({ status }) => status === "rejected")).toMatchObject({ reason: { code: "CONFLICT" } });

  const session = await getAuth().api.signInEmail({ body: { email, password } });
  expect(session.user).toMatchObject({ name: "Novo admin", email, isSuperAdmin: true });
  expect(await db.select().from(memberships).where(eq(memberships.userId, session.user.id))).toEqual([]);
  expect(await db.select().from(auditLogs).where(eq(auditLogs.targetId, session.user.id))).toMatchObject([
    { action: "super_admin.created", actorUserId: actor.userId, metadata: { via: "painel", email } },
  ]);
});

test("recusa criação por um usuário de lava-jato e valida a confirmação da senha", async () => {
  const actor = await makeSuperAdmin();
  const { ctx: owner } = await makeCompanyWithOwner(actor);
  const password = "senha-administrativa-123";
  const input = { name: "Novo admin", email: `${randomUUID()}@teste.local`, password, confirmation: password };

  await expect(createSuperAdmin({ kind: "platform", userId: owner.userId }, input)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(createSuperAdmin(actor, { ...input, confirmation: "senha-diferente" })).rejects.toThrow("As senhas precisam ser iguais.");
});
