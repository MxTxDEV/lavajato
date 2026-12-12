/** Valida as variáveis de ambiente ao iniciar o servidor (falha cedo em configuração insegura). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { env } = await import("./server/env");
    env();
  }
}
