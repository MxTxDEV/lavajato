import { randomUUID } from "node:crypto";
import type { Credentials, ProviderTemplate, SendResult, WhatsAppProvider } from "./provider";

/**
 * Provedor simulado para testes e demonstração. NÃO envia mensagens reais.
 * Bloqueado em produção (ver env.ts).
 * Regras para testar falhas: destino terminado em 0000 → falha permanente;
 * 9999 → resultado incerto; 7777 → erro temporário (retentável).
 */
export const SIMULATED_TEMPLATES: ProviderTemplate[] = [
  { name: "lavajato_confirmacao", language: "pt_BR", status: "APPROVED", category: "UTILITY", bodyText: "Olá, {{1}}! Seu horário no {{2}} está confirmado para {{3}} às {{4}}.", bodyParamCount: 4 },
  { name: "lavajato_lembrete", language: "pt_BR", status: "APPROVED", category: "UTILITY", bodyText: "Oi, {{1}}! Lembrete: {{2}} hoje às {{3}} no {{4}}.", bodyParamCount: 4 },
  { name: "lavajato_remarcacao", language: "pt_BR", status: "APPROVED", category: "UTILITY", bodyText: "Olá, {{1}}! Seu horário foi remarcado para {{2}} às {{3}}.", bodyParamCount: 3 },
  { name: "lavajato_cancelamento", language: "pt_BR", status: "APPROVED", category: "UTILITY", bodyText: "Olá, {{1}}. Seu horário de {{2}} às {{3}} foi cancelado.", bodyParamCount: 3 },
  { name: "lavajato_carro_pronto", language: "pt_BR", status: "APPROVED", category: "UTILITY", bodyText: "Oi, {{1}}! Seu {{2}} está pronto para retirada no {{3}}.", bodyParamCount: 3 },
  { name: "lavajato_promocao", language: "pt_BR", status: "PENDING", category: "MARKETING", bodyText: "Promoção da semana no {{1}}!", bodyParamCount: 1 },
];

export const simulatorLog: { to: string; templateName: string; bodyParams: string[]; messageId: string }[] = [];

export class SimulatorProvider implements WhatsAppProvider {
  readonly name = "simulator" as const;

  async verifyPhoneNumber(creds: Credentials) {
    if (!/^\d{5,20}$/.test(creds.phoneNumberId)) return { ok: false as const, message: "Phone Number ID inválido (simulador)." };
    if (creds.accessToken.length < 10) return { ok: false as const, message: "Token inválido (simulador)." };
    return { ok: true as const, displayPhoneNumber: "+55 11 90000-0000 (simulado)", verifiedName: "Número de teste" };
  }

  async listTemplates() {
    return { ok: true as const, templates: SIMULATED_TEMPLATES };
  }

  async sendTemplate(_creds: Credentials, input: { to: string; templateName: string; bodyParams: string[] }): Promise<SendResult> {
    if (input.to.endsWith("0000")) return { ok: false, kind: "permanent", code: "131026", message: "Número não está no WhatsApp (simulado)." };
    if (input.to.endsWith("9999")) return { ok: false, kind: "ambiguous", code: "timeout", message: "Sem resposta (simulado)." };
    if (input.to.endsWith("7777")) return { ok: false, kind: "retryable", code: "130429", message: "Limite de envio (simulado)." };
    const messageId = `wamid.SIM.${randomUUID()}`;
    simulatorLog.push({ to: input.to, templateName: input.templateName, bodyParams: input.bodyParams, messageId });
    return { ok: true, messageId };
  }
}
