/**
 * Processador da fila de mensagens automáticas (WhatsApp).
 * Roda em loop: a cada WORKER_INTERVAL_SECONDS (padrão 30) envia o que estiver vencido.
 * Pode haver mais de um worker: os jobs são reivindicados com FOR UPDATE SKIP LOCKED.
 *
 * Uso: npm run worker            (contínuo)
 *      npm run worker -- --once  (uma passada, útil em cron)
 */
import { getPool } from "@/server/db";
import { processDueJobs } from "@/server/whatsapp/processor";
import { providerMode } from "@/server/whatsapp";

const interval = Math.max(5, Number(process.env.WORKER_INTERVAL_SECONDS ?? 30)) * 1000;
let stopping = false;

async function tick() {
  try {
    const r = await processDueJobs();
    if (r.claimed > 0) console.log(`[fila] ${new Date().toISOString()} ${JSON.stringify(r)}`);
  } catch (err) {
    console.error("[fila] erro:", err instanceof Error ? err.message : err);
  }
}

async function main() {
  console.log(`[fila] iniciando · provedor=${providerMode()} · intervalo=${interval / 1000}s`);
  if (process.argv.includes("--once")) {
    await tick();
    return;
  }
  while (!stopping) {
    await tick();
    await new Promise((r) => setTimeout(r, interval));
  }
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    console.log(`[fila] ${sig} recebido, encerrando…`);
    stopping = true;
  });
}

main().finally(() => getPool().end());
