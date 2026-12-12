import "server-only";
import { after } from "next/server";
import { providerMode } from ".";
import { processDueJobs } from "./processor";

/**
 * Processa a fila logo depois de responder ao usuário, para confirmação,
 * remarcação, cancelamento e "carro pronto" saírem na hora. É só um
 * adiantamento: o agendador externo continua processando a fila (lembretes
 * e o que falhar aqui).
 */
export function kickQueue() {
  if (providerMode() === "disabled") return;
  after(async () => {
    try {
      await processDueJobs();
    } catch (err) {
      console.error("[fila] erro ao processar após a ação:", err instanceof Error ? err.message : "erro");
    }
  });
}
