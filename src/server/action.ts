import "server-only";
import { ZodError } from "zod";
import { AppError } from "./errors";

export type ActionResult<T = unknown> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

/** Executa uma action convertendo erros esperados em mensagens seguras. */
export async function runAction<T>(fn: () => Promise<T>, message?: string): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data, message };
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    if (err instanceof ZodError) return { ok: false, error: err.issues[0]?.message ?? "Dados inválidos." };
    // Erros de redirect/notFound do Next precisam continuar subindo.
    if (err && typeof err === "object" && "digest" in err) throw err;
    console.error("[action] erro inesperado:", err instanceof Error ? err.message : err);
    return { ok: false, error: "Algo deu errado. Tente novamente." };
  }
}

export function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}
