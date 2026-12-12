import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import {
  appointments,
  automations,
  customers,
  manualTemplates,
  messageJobs,
  messageLogs,
  metaTemplates,
  whatsappConfigs,
} from "../db/schema";
import { assertOwner, type TenantContext } from "../context";
import { audit } from "../audit";
import { conflict, invalid, isUniqueViolation, notFound } from "../errors";
import { decryptSecret, encryptSecret, hasEncryptionKey } from "../crypto";
import { getProvider, providerMode } from "../whatsapp";
import { templateValuesFor } from "../whatsapp/messages";
import {
  buildWaMeLink,
  DEFAULT_MANUAL_TEMPLATES,
  renderTemplate,
  TEMPLATE_VARIABLES,
  unknownVariables,
} from "@/lib/message-template";
import type { MessageEvent } from "@/lib/labels";

const EVENTS = ["confirmation", "reminder", "rescheduled", "cancelled", "ready"] as const;

/* ------------------------------ Manual ------------------------------ */

/**
 * Mensagem manual (wa.me) para um atendimento. Gerar ou abrir o link NÃO registra envio:
 * o lavador revisa e envia no próprio WhatsApp.
 */
export async function manualMessage(ctx: TenantContext, appointmentId: string, event: MessageEvent) {
  const data = await templateValuesFor(db, ctx.companyId, appointmentId);
  if (!data) throw notFound("Atendimento não encontrado.");
  const [tpl] = await db
    .select({ body: manualTemplates.body })
    .from(manualTemplates)
    .where(and(eq(manualTemplates.companyId, ctx.companyId), eq(manualTemplates.event, event)));
  const text = renderTemplate(tpl?.body ?? DEFAULT_MANUAL_TEMPLATES[event], data.values);
  return { text, link: buildWaMeLink(data.phoneE164, text), phoneE164: data.phoneE164 };
}

export async function listManualTemplates(ctx: TenantContext) {
  const rows = await db
    .select()
    .from(manualTemplates)
    .where(eq(manualTemplates.companyId, ctx.companyId))
    .orderBy(asc(manualTemplates.event));
  return EVENTS.map((event) => ({
    event,
    body: rows.find((r) => r.event === event)?.body ?? DEFAULT_MANUAL_TEMPLATES[event],
  }));
}

export async function saveManualTemplate(ctx: TenantContext, event: MessageEvent, body: string) {
  assertOwner(ctx);
  if (!EVENTS.includes(event)) throw invalid("Evento inválido.");
  const text = body.trim();
  if (text.length < 3 || text.length > 1000) throw invalid("O texto deve ter entre 3 e 1000 caracteres.");
  const unknown = unknownVariables(text);
  if (unknown.length) {
    throw invalid(`Variável não permitida: ${unknown.map((u) => `{{${u}}}`).join(", ")}. Use: ${TEMPLATE_VARIABLES.map((v) => `{{${v}}}`).join(", ")}.`);
  }
  await db
    .insert(manualTemplates)
    .values({ companyId: ctx.companyId, event, body: text })
    .onConflictDoUpdate({
      target: [manualTemplates.companyId, manualTemplates.event],
      set: { body: text, updatedAt: new Date() },
    });
}

/* ---------------------------- Integração ---------------------------- */

export async function getWhatsAppSettings(ctx: TenantContext) {
  assertOwner(ctx);
  const [cfg] = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.companyId, ctx.companyId));
  const autos = await db.select().from(automations).where(eq(automations.companyId, ctx.companyId));
  const templates = await db
    .select()
    .from(metaTemplates)
    .where(eq(metaTemplates.companyId, ctx.companyId))
    .orderBy(asc(metaTemplates.name));
  return {
    // Nunca devolve token: só os 4 últimos caracteres.
    config: cfg
      ? {
          phoneNumberId: cfg.phoneNumberId,
          wabaId: cfg.wabaId,
          hasToken: !!cfg.tokenCiphertext,
          tokenLast4: cfg.tokenLast4,
          displayPhoneNumber: cfg.displayPhoneNumber,
          verifiedName: cfg.verifiedName,
          status: cfg.status,
          lastError: cfg.lastError,
          verifiedAt: cfg.verifiedAt,
          reminderLeadMinutes: cfg.reminderLeadMinutes,
        }
      : null,
    automations: EVENTS.map(
      (event) =>
        autos.find((a) => a.event === event) ?? {
          event,
          enabled: false,
          templateName: null,
          templateLanguage: null,
          bodyParams: [] as string[],
        },
    ),
    templates,
    providerMode: providerMode(),
    encryptionReady: hasEncryptionKey(),
  };
}

const credsSchema = z.object({
  phoneNumberId: z.string().trim().regex(/^\d{5,25}$/, "Phone Number ID deve conter apenas números"),
  wabaId: z.string().trim().regex(/^\d{5,25}$/, "ID da conta comercial (WABA) deve conter apenas números"),
  accessToken: z.string().trim().max(2000).optional(),
});

/** Salva credenciais (token cifrado). A integração fica pendente até validar. */
export async function saveCredentials(ctx: TenantContext, raw: z.input<typeof credsSchema>) {
  assertOwner(ctx);
  const input = credsSchema.parse(raw);
  const [current] = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.companyId, ctx.companyId));
  if (!input.accessToken && !current?.tokenCiphertext) throw invalid("Informe o token de acesso.");
  if (input.accessToken && !hasEncryptionKey()) {
    throw invalid("Servidor sem chave de criptografia configurada (WHATSAPP_TOKEN_ENCRYPTION_KEY).");
  }
  const tokenFields = input.accessToken
    ? { tokenCiphertext: encryptSecret(input.accessToken), tokenLast4: input.accessToken.slice(-4) }
    : {};
  try {
    await db.transaction(async (tx) => {
      await tx
        .insert(whatsappConfigs)
        .values({
          companyId: ctx.companyId,
          phoneNumberId: input.phoneNumberId,
          wabaId: input.wabaId,
          ...tokenFields,
          status: "pending",
          lastError: null,
        })
        .onConflictDoUpdate({
          target: whatsappConfigs.companyId,
          set: {
            phoneNumberId: input.phoneNumberId,
            wabaId: input.wabaId,
            ...tokenFields,
            status: "pending",
            lastError: null,
            verifiedAt: null,
            updatedAt: new Date(),
          },
        });
      await audit(tx, {
        scope: "tenant",
        action: "whatsapp.credentials_saved",
        actorUserId: ctx.userId,
        companyId: ctx.companyId,
        metadata: { phoneNumberId: input.phoneNumberId, tokenChanged: !!input.accessToken },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict("Este número já está conectado a outro lava-jato.");
    throw err;
  }
}

async function loadCreds(companyId: string) {
  const [cfg] = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.companyId, companyId));
  if (!cfg?.phoneNumberId || !cfg.tokenCiphertext) return null;
  return { cfg, creds: { phoneNumberId: cfg.phoneNumberId, accessToken: decryptSecret(cfg.tokenCiphertext) } };
}

/** Valida a conexão com a Meta e sincroniza os templates aprovados. */
export async function verifyConnection(ctx: TenantContext) {
  assertOwner(ctx);
  const provider = getProvider();
  if (!provider) throw invalid("Envio automático está desativado neste servidor (WHATSAPP_PROVIDER).");
  const loaded = await loadCreds(ctx.companyId);
  if (!loaded) throw invalid("Salve o Phone Number ID e o token antes de validar.");
  const res = await provider.verifyPhoneNumber(loaded.creds);
  if (!res.ok) {
    await db
      .update(whatsappConfigs)
      .set({ status: "error", lastError: res.message, updatedAt: new Date() })
      .where(eq(whatsappConfigs.companyId, ctx.companyId));
    return { ok: false as const, message: res.message };
  }
  await db
    .update(whatsappConfigs)
    .set({
      status: "connected",
      lastError: null,
      verifiedAt: new Date(),
      displayPhoneNumber: res.displayPhoneNumber,
      verifiedName: res.verifiedName,
      updatedAt: new Date(),
    })
    .where(eq(whatsappConfigs.companyId, ctx.companyId));
  await audit(db, {
    scope: "tenant",
    action: "whatsapp.connected",
    actorUserId: ctx.userId,
    companyId: ctx.companyId,
    metadata: { provider: provider.name },
  });
  const sync = await syncTemplates(ctx);
  return { ok: true as const, templates: sync.count };
}

export async function syncTemplates(ctx: TenantContext) {
  assertOwner(ctx);
  const provider = getProvider();
  if (!provider) throw invalid("Envio automático está desativado neste servidor.");
  const loaded = await loadCreds(ctx.companyId);
  if (!loaded?.cfg.wabaId) throw invalid("Configure a conta comercial (WABA) primeiro.");
  const res = await provider.listTemplates({ ...loaded.creds, wabaId: loaded.cfg.wabaId });
  if (!res.ok) throw invalid(`Não foi possível buscar os templates: ${res.message}`);
  await db.transaction(async (tx) => {
    await tx.delete(metaTemplates).where(eq(metaTemplates.companyId, ctx.companyId));
    if (res.templates.length) {
      await tx.insert(metaTemplates).values(
        res.templates.map((t) => ({
          companyId: ctx.companyId,
          name: t.name,
          language: t.language,
          status: t.status,
          category: t.category,
          bodyText: t.bodyText,
          bodyParamCount: t.bodyParamCount,
        })),
      );
    }
    // Automação cujo template deixou de estar aprovado é desligada.
    const approved = new Set(res.templates.filter((t) => t.status === "APPROVED").map((t) => `${t.name}|${t.language}`));
    const autos = await tx.select().from(automations).where(eq(automations.companyId, ctx.companyId));
    for (const a of autos) {
      if (a.enabled && !approved.has(`${a.templateName}|${a.templateLanguage}`)) {
        await tx.update(automations).set({ enabled: false, updatedAt: new Date() }).where(eq(automations.id, a.id));
      }
    }
  });
  return { count: res.templates.length };
}

export async function disconnectWhatsApp(ctx: TenantContext) {
  assertOwner(ctx);
  await db.transaction(async (tx) => {
    await tx
      .update(whatsappConfigs)
      .set({
        phoneNumberId: null,
        wabaId: null,
        tokenCiphertext: null,
        tokenLast4: null,
        displayPhoneNumber: null,
        verifiedName: null,
        status: "not_configured",
        lastError: null,
        verifiedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(whatsappConfigs.companyId, ctx.companyId));
    await tx.update(automations).set({ enabled: false }).where(eq(automations.companyId, ctx.companyId));
    await tx.delete(metaTemplates).where(eq(metaTemplates.companyId, ctx.companyId));
    await tx
      .update(messageJobs)
      .set({ status: "cancelled", reason: "WhatsApp desconectado", updatedAt: new Date() })
      .where(and(eq(messageJobs.companyId, ctx.companyId), eq(messageJobs.status, "scheduled")));
    await audit(tx, { scope: "tenant", action: "whatsapp.disconnected", actorUserId: ctx.userId, companyId: ctx.companyId });
  });
}

const automationSchema = z.object({
  enabled: z.boolean(),
  templateName: z.string().trim().max(512).optional(),
  templateLanguage: z.string().trim().max(15).optional(),
  bodyParams: z.array(z.enum(TEMPLATE_VARIABLES)).max(10),
});

/** Liga/desliga automação. Só liga com integração conectada e template APROVADO pela Meta. */
export async function saveAutomation(ctx: TenantContext, event: MessageEvent, raw: z.input<typeof automationSchema>) {
  assertOwner(ctx);
  if (!EVENTS.includes(event)) throw invalid("Evento inválido.");
  const input = automationSchema.parse(raw);
  if (input.templateName) {
    const [tpl] = await db
      .select()
      .from(metaTemplates)
      .where(
        and(
          eq(metaTemplates.companyId, ctx.companyId),
          eq(metaTemplates.name, input.templateName),
          eq(metaTemplates.language, input.templateLanguage ?? ""),
        ),
      );
    if (!tpl) throw invalid("Template não encontrado. Sincronize os templates.");
    if (input.enabled && tpl.status !== "APPROVED") {
      throw invalid("Este template ainda não foi aprovado pela Meta. Edição local não substitui a aprovação.");
    }
    if (input.bodyParams.length !== tpl.bodyParamCount) {
      throw invalid(`O template tem ${tpl.bodyParamCount} variável(is); você mapeou ${input.bodyParams.length}.`);
    }
  }
  if (input.enabled) {
    if (!input.templateName) throw invalid("Escolha um template aprovado antes de ligar.");
    const [cfg] = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.companyId, ctx.companyId));
    if (cfg?.status !== "connected") throw invalid("Conecte e valide o WhatsApp antes de ligar automações.");
  }
  await db.transaction(async (tx) => {
    await tx
      .insert(automations)
      .values({
        companyId: ctx.companyId,
        event,
        enabled: input.enabled,
        templateName: input.templateName || null,
        templateLanguage: input.templateLanguage || null,
        bodyParams: input.bodyParams,
      })
      .onConflictDoUpdate({
        target: [automations.companyId, automations.event],
        set: {
          enabled: input.enabled,
          templateName: input.templateName || null,
          templateLanguage: input.templateLanguage || null,
          bodyParams: input.bodyParams,
          updatedAt: new Date(),
        },
      });
    if (!input.enabled) {
      await tx
        .update(messageJobs)
        .set({ status: "cancelled", reason: "Automação desligada", updatedAt: new Date() })
        .where(
          and(eq(messageJobs.companyId, ctx.companyId), eq(messageJobs.event, event), eq(messageJobs.status, "scheduled")),
        );
    }
    await audit(tx, {
      scope: "tenant",
      action: "whatsapp.automation",
      actorUserId: ctx.userId,
      companyId: ctx.companyId,
      metadata: { event, enabled: input.enabled, template: input.templateName },
    });
  });
}

export async function saveReminderLead(ctx: TenantContext, minutes: number) {
  assertOwner(ctx);
  if (!Number.isInteger(minutes) || minutes < 15 || minutes > 2880) {
    throw invalid("Antecedência deve ficar entre 15 minutos e 48 horas.");
  }
  await db
    .update(whatsappConfigs)
    .set({ reminderLeadMinutes: minutes, updatedAt: new Date() })
    .where(eq(whatsappConfigs.companyId, ctx.companyId));
}

/* ----------------------------- Histórico ---------------------------- */

export async function messageHistory(ctx: TenantContext, limit = 100) {
  const jobs = await db
    .select({
      id: messageJobs.id,
      event: messageJobs.event,
      status: messageJobs.status,
      scheduledFor: messageJobs.scheduledFor,
      attempts: messageJobs.attempts,
      reason: messageJobs.reason,
      updatedAt: messageJobs.updatedAt,
      appointmentId: messageJobs.appointmentId,
      customerName: customers.name,
    })
    .from(messageJobs)
    .innerJoin(appointments, eq(appointments.id, messageJobs.appointmentId))
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .where(eq(messageJobs.companyId, ctx.companyId))
    .orderBy(desc(messageJobs.createdAt))
    .limit(limit);
  const logs = jobs.length
    ? await db
        .select()
        .from(messageLogs)
        .where(
          and(
            eq(messageLogs.companyId, ctx.companyId),
            inArray(
              messageLogs.jobId,
              jobs.map((j) => j.id),
            ),
          ),
        )
    : [];
  return jobs.map((j) => ({ ...j, log: logs.filter((l) => l.jobId === j.id).at(-1) ?? null }));
}

/**
 * Reenvio controlado do MESMO job (mesma chave de deduplicação: nunca cria duplicata).
 * - failed: falha definitiva da Meta → pode reenviar.
 * - unknown: resultado incerto → só com confirmação explícita (pode duplicar no cliente).
 * - sent: já aceito pela Meta → recusado.
 */
export async function retryJob(ctx: TenantContext, jobId: string, confirmUnknown = false) {
  assertOwner(ctx);
  return db.transaction(async (tx) => {
    const [job] = await tx
      .select()
      .from(messageJobs)
      .where(and(eq(messageJobs.id, jobId), eq(messageJobs.companyId, ctx.companyId)))
      .for("update");
    if (!job) throw notFound("Envio não encontrado.");
    if (job.status === "sent") throw conflict("Esta mensagem já foi aceita pela Meta. Não será reenviada.");
    if (job.status === "unknown" && !confirmUnknown) {
      throw conflict("Resultado incerto: a mensagem pode ter chegado. Confirme para reenviar mesmo assim.");
    }
    if (!["failed", "unknown", "skipped"].includes(job.status)) {
      throw conflict("Este envio não pode ser reenviado agora.");
    }
    const [updated] = await tx
      .update(messageJobs)
      .set({ status: "scheduled", attempts: 0, scheduledFor: new Date(), reason: "Reenvio manual", updatedAt: new Date() })
      .where(eq(messageJobs.id, job.id))
      .returning();
    await audit(tx, {
      scope: "tenant",
      action: "whatsapp.job_retry",
      actorUserId: ctx.userId,
      companyId: ctx.companyId,
      targetType: "message_job",
      targetId: job.id,
      metadata: { previousStatus: job.status },
    });
    return updated;
  });
}
