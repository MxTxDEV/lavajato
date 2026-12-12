/**
 * Cria o primeiro (ou outro) Super Admin. Não existe cadastro público:
 * só quem tem acesso ao servidor e ao banco consegue executar este script.
 *
 * Uso:
 *   SUPER_ADMIN_PASSWORD='senha-forte' npm run admin:create -- --email admin@empresa.com --name "Nome"
 * ou sem a variável: a senha é lida da entrada padrão (não aparece no histórico do shell).
 *
 * --if-none: não faz nada (e sai com sucesso) se já existir algum Super Admin.
 * Usado na inicialização do Docker e no build da Vercel.
 */
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";
import { eq, sql } from "drizzle-orm";
import { db, getPool, type DbOrTx } from "@/server/db";
import { account, auditLogs, memberships, user } from "@/server/db/schema";
import { getAuth } from "@/server/auth/auth";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function readPassword(): Promise<string> {
  if (process.env.SUPER_ADMIN_PASSWORD) return process.env.SUPER_ADMIN_PASSWORD;
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: false });
  process.stderr.write("Senha do Super Admin (mín. 12 caracteres): ");
  for await (const line of rl) {
    rl.close();
    return line.trim();
  }
  return "";
}

async function hasSuperAdmin(database: DbOrTx): Promise<boolean> {
  const [admin] = await database.select({ id: user.id }).from(user).where(eq(user.isSuperAdmin, true)).limit(1);
  return Boolean(admin);
}

async function main() {
  const email = arg("email")?.trim().toLowerCase();
  const name = arg("name")?.trim() || "Super Admin";
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error("Informe --email válido.");
  }
  const onlyIfNone = process.argv.includes("--if-none");
  if (onlyIfNone && await hasSuperAdmin(db)) {
    console.log("Já existe um Super Admin; nada a fazer.");
    return;
  }
  const password = await readPassword();
  if (password.length < 12) throw new Error("A senha do Super Admin precisa ter pelo menos 12 caracteres.");

  const ctx = await getAuth().$context;
  const hash = await ctx.password.hash(password);
  const id = randomBytes(18).toString("base64url");
  const created = await db.transaction(async (tx) => {
    // Serializa a criação inicial em deploys que compartilham o mesmo banco.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('lavajato:create-super-admin'))`);
    if (onlyIfNone && await hasSuperAdmin(tx)) return false;
    const [existing] = await tx.select({ id: user.id }).from(user).where(eq(user.email, email));
    if (existing) throw new Error("Já existe um usuário com este e-mail. Use outro e-mail para o Super Admin.");

    const now = new Date();
    await tx.insert(user).values({ id, name, email, emailVerified: true, isSuperAdmin: true, createdAt: now, updatedAt: now });
    await tx.insert(account).values({
      id: randomBytes(18).toString("base64url"),
      accountId: id,
      providerId: "credential",
      userId: id,
      password: hash,
      createdAt: now,
      updatedAt: now,
    });
    const m = await tx.select().from(memberships).where(eq(memberships.userId, id));
    if (m.length) throw new Error("Super Admin não pode ter vínculo com empresa.");
    await tx.insert(auditLogs).values({ scope: "platform", action: "super_admin.created", actorUserId: id, targetType: "user", targetId: id, metadata: { via: "cli" } });
    return true;
  });
  console.log(created
    ? `Super Admin criado: ${email}. Entre em /admin/entrar e ative a verificação em duas etapas.`
    : "Já existe um Super Admin; nada a fazer.");
}

main()
  .catch((err) => {
    console.error("Erro:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => getPool().end());
