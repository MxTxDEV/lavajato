import QRCode from "qrcode";
import type { SendResult } from "./provider";

/**
 * Cliente da Evolution API (servidor próprio, conexão por QR Code).
 * EVOLUTION_API_URL e EVOLUTION_API_KEY são da plataforma; cada lava-jato tem a
 * própria instância (número) no servidor. A chave nunca vai ao navegador nem a logs.
 */

export type EvolutionState = "open" | "connecting" | "close" | "missing" | "unknown";
export type EvolutionQr = { kind: "qr"; image: string } | { kind: "connected" } | { kind: "error"; message: string };

/** Falhas em que a requisição não chegou a sair: seguro tentar de novo. */
const NOT_SENT = new Set(["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN"]);
const NO_SERVER = "Não foi possível falar com o servidor do WhatsApp (Evolution). Tente de novo em instantes.";

function serverConfig() {
  const url = process.env.EVOLUTION_API_URL?.trim().replace(/\/+$/, "");
  const key = process.env.EVOLUTION_API_KEY?.trim();
  return url && key ? { url, key } : null;
}

export function evolutionConfigured() {
  return serverConfig() !== null;
}

/** O prefixo evita colisão com outros sistemas no mesmo servidor Evolution. */
export function evolutionInstance(companyId: string) {
  return `lavajato_${companyId}`;
}

function call(path: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}) {
  const cfg = serverConfig();
  if (!cfg) throw new Error("Evolution API não configurada");
  return fetch(`${cfg.url}${path}`, {
    method: init.method ?? "GET",
    headers: { apikey: cfg.key, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(init.timeoutMs ?? 15_000),
    cache: "no-store",
  });
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

function httpError(status: number) {
  if (status === 401 || status === 403) return "O servidor Evolution recusou a chave (EVOLUTION_API_KEY).";
  return `O servidor Evolution respondeu com erro (HTTP ${status}).`;
}

export async function evolutionState(instance: string): Promise<EvolutionState> {
  try {
    const res = await call(`/instance/connectionState/${encodeURIComponent(instance)}`, { timeoutMs: 6_000 });
    if (res.status === 404) return "missing";
    if (!res.ok) return "unknown";
    const state = obj(obj(await res.json()).instance).state;
    return state === "open" || state === "connecting" || state === "close" ? state : "unknown";
  } catch {
    return "unknown";
  }
}

/** Aceita o QR como imagem (base64) ou como código, conforme a versão da Evolution. */
async function readQr(json: unknown): Promise<EvolutionQr> {
  const root = obj(json);
  const nested = obj(root.qrcode);
  const base64 = root.base64 ?? nested.base64;
  if (typeof base64 === "string" && base64) {
    return { kind: "qr", image: base64.startsWith("data:image") ? base64 : `data:image/png;base64,${base64}` };
  }
  const code = root.code ?? nested.code;
  if (typeof code === "string" && code) return { kind: "qr", image: await QRCode.toDataURL(code, { width: 320, margin: 2 }) };
  if (obj(root.instance).state === "open") return { kind: "connected" };
  return { kind: "error", message: "O QR Code ainda não ficou pronto. Tente de novo em alguns segundos." };
}

/** QR Code para parear o número. Cria a instância na primeira vez. */
export async function evolutionQr(instance: string): Promise<EvolutionQr> {
  try {
    let res = await call(`/instance/connect/${encodeURIComponent(instance)}`);
    if (res.status === 404) {
      res = await call("/instance/create", {
        method: "POST",
        body: { instanceName: instance, integration: "WHATSAPP-BAILEYS", qrcode: true },
      });
    }
    if (!res.ok) return { kind: "error", message: httpError(res.status) };
    return await readQr(await res.json());
  } catch {
    return { kind: "error", message: NO_SERVER };
  }
}

/** Número realmente pareado, em E.164. */
export async function evolutionNumber(instance: string): Promise<string | null> {
  try {
    const res = await call(`/instance/fetchInstances?instanceName=${encodeURIComponent(instance)}`, { timeoutMs: 6_000 });
    if (!res.ok) return null;
    const json: unknown = await res.json();
    for (const item of Array.isArray(json) ? json : [json]) {
      const root = obj(item);
      const nested = obj(root.instance);
      if ((root.name ?? root.instanceName ?? nested.instanceName) !== instance) continue;
      const owner = root.ownerJid ?? root.owner ?? nested.ownerJid ?? nested.owner;
      const digits = typeof owner === "string" ? owner.split(/[@:]/)[0].replace(/\D/g, "") : "";
      return digits ? `+${digits}` : null;
    }
    return null;
  } catch {
    return null;
  }
}

export async function evolutionLogout(instance: string): Promise<{ ok: true } | { ok: false; message: string }> {
  let message = NO_SERVER;
  try {
    const res = await call(`/instance/logout/${encodeURIComponent(instance)}`, { method: "DELETE" });
    if (res.ok) return { ok: true };
    message = httpError(res.status);
  } catch {
    // confere o estado real abaixo
  }
  // A Evolution pode responder erro mesmo tendo desconectado: vale o estado real.
  const state = await evolutionState(instance);
  return state === "close" || state === "missing" ? { ok: true } : { ok: false, message };
}

/** Envia texto. Só marca como retentável o que com certeza não foi entregue. */
export async function evolutionSendText(instance: string, to: string, text: string): Promise<SendResult> {
  let res: Response;
  try {
    res = await call(`/message/sendText/${encodeURIComponent(instance)}`, {
      method: "POST",
      body: { number: to, text },
      timeoutMs: 20_000,
    });
  } catch (err) {
    const code = (err as { cause?: { code?: string } })?.cause?.code;
    if (code && NOT_SENT.has(code)) return { ok: false, kind: "retryable", code, message: "Sem conexão com o servidor Evolution." };
    return { ok: false, kind: "ambiguous", code: code ?? "timeout", message: "Sem resposta do servidor Evolution (resultado incerto)." };
  }
  const raw = await res.text().catch(() => "");
  if (res.ok) {
    let id: unknown;
    try {
      id = obj(obj(JSON.parse(raw)).key).id;
    } catch {
      id = undefined;
    }
    if (typeof id === "string" && id) return { ok: true, messageId: id };
    return { ok: false, kind: "ambiguous", message: "Resposta da Evolution sem ID da mensagem." };
  }
  const code = String(res.status);
  if (/"exists"\s*:\s*false/i.test(raw)) {
    return { ok: false, kind: "permanent", code, message: "Este número não tem WhatsApp. Corrija o telefone do cliente." };
  }
  if (/connection closed/i.test(raw)) {
    return { ok: false, kind: "retryable", code, message: "O WhatsApp do lava-jato está desconectado. Reconecte pelo QR Code." };
  }
  if (res.status === 429) return { ok: false, kind: "retryable", code, message: "Limite de envio do servidor Evolution." };
  if (res.status === 404) return { ok: false, kind: "permanent", code, message: "WhatsApp não conectado. Gere o QR Code." };
  if (res.status >= 500) return { ok: false, kind: "ambiguous", code, message: "Erro no servidor Evolution (resultado incerto)." };
  return { ok: false, kind: "permanent", code, message: httpError(res.status) };
}
