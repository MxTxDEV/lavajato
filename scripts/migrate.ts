/**
 * Aplica as migrações SQL em ./drizzle. Idempotente: pode rodar a cada deploy.
 * Uso: DATABASE_URL=... npm run db:migrate
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import path from "node:path";
import { normalizeDatabaseUrl } from "../src/server/db";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL não configurado");
  const pool = new Pool({ connectionString: normalizeDatabaseUrl(url), max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
    console.log("Migrações aplicadas.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Falha ao migrar:", err);
  process.exit(1);
});
