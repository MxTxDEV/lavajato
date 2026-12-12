/**
 * Build na Vercel (a Vercel roda "vercel-build" no lugar de "build" quando existe).
 * Em produção aplica as migrações antes do build; deploys de prévia não tocam no banco,
 * para que um PR ainda não mergeado nunca altere o schema de produção.
 */
import { spawnSync } from "node:child_process";

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: false });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

/**
 * Bootstrap opcional do primeiro Super Admin, para quem não pode rodar o script localmente.
 * Só age com BOOTSTRAP_SUPER_ADMIN_EMAIL e BOOTSTRAP_SUPER_ADMIN_PASSWORD definidos (variáveis
 * que só quem administra o projeto na Vercel consegue criar) e só se ainda não houver nenhum
 * Super Admin. Depois do primeiro uso, apague as duas variáveis.
 */
function bootstrapSuperAdmin() {
  const email = process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL;
  const password = process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD;
  if (!email || !password) return;
  const r = spawnSync("npx", ["tsx", "scripts/create-super-admin.ts", "--email", email, "--if-none"], {
    stdio: "inherit",
    env: { ...process.env, SUPER_ADMIN_PASSWORD: password },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

if (process.env.VERCEL_ENV === "production") {
  if (!process.env.DATABASE_URL) {
    console.error(
      "DATABASE_URL não está configurado no projeto da Vercel. Conecte um Postgres (Storage › Neon) e faça um novo deploy.",
    );
    process.exit(1);
  }
  run("npx", ["tsx", "scripts/migrate.ts"]);
  bootstrapSuperAdmin();
} else {
  console.log(`VERCEL_ENV=${process.env.VERCEL_ENV ?? "?"}: migrações ignoradas (só rodam em produção).`);
}
run("npx", ["next", "build"]);
