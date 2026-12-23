import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { automations, messageJobs, whatsappConfigs } from "../db/schema";
import { assertOwner, type TenantContext } from "../context";
import { auditTenant } from "../audit";
import { invalid } from "../errors";
import { providerMode } from "../whatsapp";
import { evolutionInstance, evolutionLogout, evolutionNumber, evolutionQr, evolutionState } from "../whatsapp/evolution-client";
import { disconnectWhatsApp } from "./whatsapp";
import { EVENT_LABEL, type MessageEvent } from "@/lib/labels";

const EVENTS = Object.keys(EVENT_LABEL) as MessageEvent[];

function requireEvolution(ctx: TenantContext) {
  assertOwner(ctx);
  if (providerMode() !== "evolution") throw invalid("O envio pela Evolution API não está ativado neste servidor.");
  // A instância vem sempre da empresa da sessão: nunca do navegador.
  return evolutionInstance(ctx.companyId);
}

async function loadConfig(companyId: string) {
  const [cfg] = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.companyId, companyId));
  return cfg;
}

/** Consulta a Evolution e guarda a situação real da conexão. */
export async function refreshEvolution(ctx: TenantContext): Promise<{ connected: boolean }> {
  const instance = requireEvolution(ctx);
  const cfg = await loadConfig(ctx.companyId);
  // Nunca pediu QR Code: não há o que consultar.
  if (cfg?.phoneNumberId !== instance) return { connected: false };
  const state = await evolutionState(instance);

  if (state === "open") {
    if (cfg.status === "connected" && cfg.displayPhoneNumber) return { connected: true };
    const phone = await evolutionNumber(instance);
    await db
      .update(whatsappConfigs)
      .set({
        status: "connected",
        lastError: null,
        displayPhoneNumber: phone ?? cfg.displayPhoneNumber,
        verifiedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(whatsappConfigs.companyId, ctx.companyId));
    if (cfg.status !== "connected") await auditTenant(db, ctx, { action: "whatsapp.connected", metadata: { provider: "evolution" } });
    return { connected: true };
  }
  if ((state === "close" || state === "missing") && cfg.status === "connected") {
    await db
      .update(whatsappConfigs)
      .set({ status: "error", lastError: "O WhatsApp foi desconectado. Gere um novo QR Code para voltar a enviar.", updatedAt: new Date() })
      .where(eq(whatsappConfigs.companyId, ctx.companyId));
    return { connected: false };
  }
  // "connecting"/"unknown" pode ser só uma oscilação: mantém o que estava salvo.
  return { connected: cfg.status === "connected" };
}

export async function connectEvolution(ctx: TenantContext): Promise<{ connected: boolean; image?: string }> {
  const instance = requireEvolution(ctx);
  const qr = await evolutionQr(instance);
  if (qr.kind === "error") throw invalid(qr.message);
  const cfg = await loadConfig(ctx.companyId);
  if (cfg?.phoneNumberId !== instance) {
    // Primeira conexão pela Evolution: descarta credenciais da Meta, se houver.
    const fields = {
      phoneNumberId: instance,
      wabaId: null,
      tokenCiphertext: null,
      tokenLast4: null,
      displayPhoneNumber: null,
      verifiedName: null,
      verifiedAt: null,
      status: "pending" as const,
      lastError: null,
      updatedAt: new Date(),
    };
    await db
      .insert(whatsappConfigs)
      .values({ companyId: ctx.companyId, ...fields })
      .onConflictDoUpdate({ target: whatsappConfigs.companyId, set: fields });
  }
  if (qr.kind === "connected") return refreshEvolution(ctx);
  return { connected: false, image: qr.image };
}

export async function disconnectEvolution(ctx: TenantContext) {
  const instance = requireEvolution(ctx);
  const res = await evolutionLogout(instance);
  if (!res.ok) throw invalid(res.message);
  await disconnectWhatsApp(ctx);
}

/** Liga exatamente os eventos marcados e desliga os demais. */
export async function saveEvolutionAutomations(ctx: TenantContext, selected: string[]) {
  const instance = requireEvolution(ctx);
  if (selected.some((e) => !(EVENTS as string[]).includes(e))) throw invalid("Evento inválido.");
  const cfg = await loadConfig(ctx.companyId);
  const current = await db.select().from(automations).where(eq(automations.companyId, ctx.companyId));
  const wasOn = (e: MessageEvent) => current.some((a) => a.event === e && a.enabled);
  const connected = cfg?.phoneNumberId === instance && cfg.status === "connected";
  if (!connected && EVENTS.some((e) => selected.includes(e) && !wasOn(e))) {
    throw invalid("Conecte o WhatsApp pelo QR Code antes de ligar mensagens automáticas.");
  }
  const off = EVENTS.filter((e) => !selected.includes(e));
  await db.transaction(async (tx) => {
    for (const event of EVENTS) {
      const enabled = selected.includes(event);
      await tx
        .insert(automations)
        .values({ companyId: ctx.companyId, event, enabled })
        .onConflictDoUpdate({ target: [automations.companyId, automations.event], set: { enabled, updatedAt: new Date() } });
    }
    if (off.length) {
      await tx
        .update(messageJobs)
        .set({ status: "cancelled", reason: "Automação desligada", updatedAt: new Date() })
        .where(
          and(eq(messageJobs.companyId, ctx.companyId), inArray(messageJobs.event, off), eq(messageJobs.status, "scheduled")),
        );
    }
    await auditTenant(tx, ctx, { action: "whatsapp.automation", metadata: { provider: "evolution", enabled: selected } });
  });
}
