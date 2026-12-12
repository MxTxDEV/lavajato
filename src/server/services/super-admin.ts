import { z } from "zod";
import { audit } from "../audit";
import { getAuth } from "../auth/auth";
import { resolvePlatformContext, type PlatformContext } from "../context";
import { randomToken } from "../crypto";
import { db, type DbOrTx } from "../db";
import { account, user } from "../db/schema";
import { conflict } from "../errors";

const superAdminInput = z.object({
  name: z.string().trim().min(1, "Informe o nome.").max(120, "Use até 120 caracteres no nome."),
  email: z.string().trim().toLowerCase().email("Informe um e-mail válido."),
  password: z.string().min(12, "Use pelo menos 12 caracteres na senha.").max(128, "Use até 128 caracteres na senha."),
  confirmation: z.string(),
}).refine(({ password, confirmation }) => password === confirmation, {
  path: ["confirmation"],
  message: "As senhas precisam ser iguais.",
});

export async function createSuperAdmin(ctx: PlatformContext, input: z.input<typeof superAdminInput>) {
  const { name, email, password } = superAdminInput.parse(input);
  const auth = await getAuth().$context;
  const passwordHash = await auth.password.hash(password);
  await db.transaction(async (tx) => {
    await resolvePlatformContext(ctx.userId, tx);
    await insertSuperAdmin(tx, { name, email, passwordHash, actorUserId: ctx.userId });
  });
}

export async function insertSuperAdmin(
  tx: DbOrTx,
  input: { name: string; email: string; passwordHash: string; actorUserId?: string },
) {
  const id = randomToken(18);
  const now = new Date();
  const [created] = await tx.insert(user).values({
    id, name: input.name, email: input.email, emailVerified: true, isSuperAdmin: true, createdAt: now, updatedAt: now,
  }).onConflictDoNothing({ target: user.email }).returning({ id: user.id });
  if (!created) throw conflict("Já existe uma conta com este e-mail.");

  await tx.insert(account).values({
    id: randomToken(18), accountId: id, providerId: "credential", userId: id,
    password: input.passwordHash, createdAt: now, updatedAt: now,
  });
  await audit(tx, {
    scope: "platform",
    action: "super_admin.created",
    actorUserId: input.actorUserId ?? id,
    targetType: "user",
    targetId: id,
    metadata: input.actorUserId ? { via: "painel", email: input.email } : { via: "cli" },
  });
}
