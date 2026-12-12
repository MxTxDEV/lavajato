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

if (process.env.VERCEL_ENV === "production") {
  if (!process.env.DATABASE_URL) {
    console.error(
      "DATABASE_URL não está configurado no projeto da Vercel. Conecte um Postgres (Storage › Neon) e faça um novo deploy.",
    );
    process.exit(1);
  }
  run("npx", ["tsx", "scripts/migrate.ts"]);
} else {
  console.log(`VERCEL_ENV=${process.env.VERCEL_ENV ?? "?"}: migrações ignoradas (só rodam em produção).`);
}
run("npx", ["next", "build"]);
