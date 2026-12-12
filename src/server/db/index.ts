import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

type DB = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __lavajatoPool?: Pool; __lavajatoDb?: DB };

/**
 * O driver pg trata sslmode=require como verify-full e avisa que isso mudará na próxima versão.
 * Fixamos verify-full (o comportamento atual, mais seguro) para não depender dessa mudança.
 */
export function normalizeDatabaseUrl(url: string): string {
  return url.replace(/([?&])sslmode=(prefer|require|verify-ca)(?=&|$)/, "$1sslmode=verify-full");
}

function createPool() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL não configurado");
  const url = normalizeDatabaseUrl(raw);
  return new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? (process.env.VERCEL ? 3 : 10)) });
}

export function getPool(): Pool {
  if (!globalForDb.__lavajatoPool) globalForDb.__lavajatoPool = createPool();
  return globalForDb.__lavajatoPool;
}

export function getDb(): DB {
  if (!globalForDb.__lavajatoDb) globalForDb.__lavajatoDb = drizzle(getPool(), { schema });
  return globalForDb.__lavajatoDb;
}

/** Proxy preguiçoso: a conexão só é criada no primeiro uso (build não precisa de banco). */
export const db: DB = new Proxy({} as DB, {
  get(_t, prop) {
    const real = getDb() as unknown as Record<string | symbol, unknown>;
    const v = real[prop];
    return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(real) : v;
  },
});

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type DbOrTx = DB | Tx;
export { schema };
