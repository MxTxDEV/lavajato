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
import { createInterface } from "node:readline";
import { eq, sql } from "drizzle-orm";
import { db, getPool, type DbOrTx } from "@/server/db";
import { user } from "@/server/db/schema";
import { getAuth } from "@/server/auth/auth";
import { insertSuperAdmin } from "@/server/services/super-admin";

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
  const created = await db.transaction(async (tx) => {
    // Serializa a criação inicial em deploys que compartilham o mesmo banco.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('lavajato:create-super-admin'))`);
    if (onlyIfNone && await hasSuperAdmin(tx)) return false;
    await insertSuperAdmin(tx, { name, email, passwordHash: hash });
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
