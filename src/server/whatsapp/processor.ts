import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "../db";
import {
  appointments,
  automations,
  companies,
  manualTemplates,
  messageJobs,
  messageLogs,
  metaTemplates,
  whatsappConfigs,
} from "../db/schema";
import { decryptSecret } from "../crypto";
import { currentConsent } from "../services/customers";
import { audit } from "../audit";
import { getProvider, providerMode } from ".";
import { evolutionInstance, evolutionSendText } from "./evolution-client";
import type { SendResult } from "./provider";
import { templateValuesFor } from "./messages";
import { e164Digits } from "@/lib/phone";
import { DEFAULT_MANUAL_TEMPLATES, renderTemplate, type TemplateVariable } from "@/lib/message-template";
import type { AppointmentStatus } from "@/lib/labels";

type Job = typeof messageJobs.$inferSelect;
type Outcome = { status: Job["status"]; reason?: string; retryAt?: Date };

/** Após esse atraso, um envio não é mais feito (evita disparar notificações antigas). */
const MAX_LATENESS_MS = 6 * 60 * 60 * 1000;
/** Job "processing" sem retorno após esse tempo = resultado incerto. */
const STALE_LOCK_MS = 10 * 60 * 1000;
const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000];

const REQUIRED_STATUS: Record<Job["event"], AppointmentStatus[]> = {
  confirmation: ["scheduled"],
  reminder: ["scheduled"],
  rescheduled: ["scheduled"],
  cancelled: ["cancelled"],
  ready: ["ready"],
};

/** Envio pronto para sair, ou o motivo de não sair. */
type Delivery = { sender: string; templateName: string | null; simulated: boolean; send: () => Promise<SendResult> };
type Automation = typeof automations.$inferSelect;
type Config = typeof whatsappConfigs.$inferSelect | undefined;
type MessageData = NonNullable<Awaited<ReturnType<typeof templateValuesFor>>>;

/** Evolution: texto livre, o mesmo que o dono edita para o botão "Abrir WhatsApp". */
async function prepareEvolution(job: Job, cfg: Config, data: MessageData): Promise<Delivery | Outcome> {
  const instance = evolutionInstance(job.companyId);
  // "error" (caiu) ainda tenta: a conexão pode ter voltado sem ninguém abrir a tela.
  if (cfg?.phoneNumberId !== instance || (cfg.status !== "connected" && cfg.status !== "error")) {
    return { status: "skipped", reason: "WhatsApp não conectado" };
  }
  const [tpl] = await db
    .select({ body: manualTemplates.body })
    .from(manualTemplates)
    .where(and(eq(manualTemplates.companyId, job.companyId), eq(manualTemplates.event, job.event)));
  const text = renderTemplate(tpl?.body ?? DEFAULT_MANUAL_TEMPLATES[job.event], data.values);
  return {
    sender: instance,
    templateName: null,
    simulated: false,
    send: () => evolutionSendText(instance, e164Digits(data.phoneE164), text),
  };
}

/** Meta e simulador: só template aprovado. */
async function prepareTemplate(job: Job, auto: Automation, cfg: Config, data: MessageData): Promise<Delivery | Outcome> {
  const { templateName, templateLanguage: language } = auto;
  if (!templateName || !language) return { status: "skipped", reason: "Automação desligada" };
  if (!cfg || cfg.status !== "connected" || !cfg.phoneNumberId || !cfg.tokenCiphertext) {
    return { status: "skipped", reason: "WhatsApp não conectado" };
  }
  const [tpl] = await db
    .select()
    .from(metaTemplates)
    .where(
      and(
        eq(metaTemplates.companyId, job.companyId),
        eq(metaTemplates.name, templateName),
        eq(metaTemplates.language, language),
      ),
    );
  if (!tpl || tpl.status !== "APPROVED") return { status: "skipped", reason: "Template não aprovado pela Meta" };
  if (tpl.bodyParamCount !== auto.bodyParams.length) {
    return { status: "skipped", reason: "Variáveis do template não conferem" };
  }
  const provider = getProvider();
  if (!provider) return { status: "skipped", reason: "Envio automático desativado no servidor" };
  const phoneNumberId = cfg.phoneNumberId;
  let accessToken: string;
  try {
    accessToken = decryptSecret(cfg.tokenCiphertext);
  } catch {
    return { status: "failed", reason: "Credencial ilegível: salve o token novamente" };
  }
  return {
    sender: phoneNumberId,
    templateName,
    simulated: provider.name === "simulator",
    send: () =>
      provider.sendTemplate(
        { phoneNumberId, accessToken },
        {
          to: e164Digits(data.phoneE164),
          templateName,
          language,
          bodyParams: auto.bodyParams.map((v) => data.values[v as TemplateVariable] ?? ""),
        },
      ),
  };
}

/** Revalida tudo na hora do envio e chama o provedor. Nunca lança: devolve o desfecho. */
async function processJob(job: Job): Promise<Outcome> {
  const now = Date.now();
  const [company] = await db.select().from(companies).where(eq(companies.id, job.companyId));
  if (!company || company.status !== "active") return { status: "cancelled", reason: "Empresa suspensa" };
  if (now - job.scheduledFor.getTime() > MAX_LATENESS_MS) {
    return { status: "skipped", reason: "Expirada: horário de envio passou há muito tempo" };
  }

  // Atendimento sempre buscado com o companyId do job (isolamento).
  const [appt] = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.id, job.appointmentId), eq(appointments.companyId, job.companyId)));
  if (!appt) return { status: "cancelled", reason: "Atendimento não encontrado" };
  if (job.event !== "ready" && job.event !== "cancelled" && appt.scheduleVersion !== job.appointmentVersion) {
    return { status: "cancelled", reason: "Atendimento remarcado (versão antiga)" };
  }
  if (!REQUIRED_STATUS[job.event].includes(appt.status)) {
    return { status: "cancelled", reason: `Situação do atendimento mudou (${appt.status})` };
  }
  if (job.event === "reminder" && appt.startsAt.getTime() <= now) {
    return { status: "skipped", reason: "Horário do atendimento já passou" };
  }

  const [auto] = await db
    .select()
    .from(automations)
    .where(and(eq(automations.companyId, job.companyId), eq(automations.event, job.event)));
  if (!auto?.enabled) return { status: "skipped", reason: "Automação desligada" };
  const [cfg] = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.companyId, job.companyId));

  const data = await templateValuesFor(db, job.companyId, job.appointmentId);
  if (!data) return { status: "cancelled", reason: "Atendimento não encontrado" };
  const consent = await currentConsent(db, job.companyId, data.customerId);
  if (consent?.status !== "granted") return { status: "skipped", reason: "Cliente sem autorização para mensagens automáticas" };

  const delivery =
    providerMode() === "evolution" ? await prepareEvolution(job, cfg, data) : await prepareTemplate(job, auto, cfg, data);
  if ("status" in delivery) return delivery;

  const attempt = job.attempts + 1;
  await db.update(messageJobs).set({ attempts: attempt, updatedAt: new Date() }).where(eq(messageJobs.id, job.id));

  const result = await delivery.send();

  if (result.ok) {
    await db
      .insert(messageLogs)
      .values({
        companyId: job.companyId,
        jobId: job.id,
        appointmentId: job.appointmentId,
        phoneNumberId: delivery.sender,
        providerMessageId: result.messageId,
        templateName: delivery.templateName,
        status: "accepted",
        simulated: delivery.simulated,
      })
      .onConflictDoNothing();
    return { status: "sent" };
  }
  const why = `${result.message}${result.code ? ` (código ${result.code})` : ""}`;
  if (result.kind === "retryable" && attempt < job.maxAttempts) {
    return { status: "scheduled", reason: `Nova tentativa: ${why}`, retryAt: new Date(now + BACKOFF_MS[attempt - 1]) };
  }
  if (result.kind === "ambiguous") return { status: "unknown", reason: `${why}. Não reenviado automaticamente.` };
  return { status: "failed", reason: why };
}

/**
 * Processa a fila: marca travados como incertos, reivindica jobs vencidos
 * (FOR UPDATE SKIP LOCKED: vários workers podem rodar juntos) e envia.
 */
export async function processDueJobs(limit = 25) {
  const staleBefore = new Date(Date.now() - STALE_LOCK_MS);
  await db
    .update(messageJobs)
    .set({ status: "unknown", reason: "Processamento interrompido: resultado incerto, não reenviado", updatedAt: new Date() })
    .where(and(eq(messageJobs.status, "processing"), lt(messageJobs.lockedAt, staleBefore)));

  const claimed = await db.execute<{ id: string }>(sql`
    update ${messageJobs} set status = 'processing', locked_at = now(), updated_at = now()
    where id in (
      select id from ${messageJobs}
      where status = 'scheduled' and scheduled_for <= now()
      order by scheduled_for
      limit ${limit}
      for update skip locked
    )
    returning id
  `);
  const ids = claimed.rows.map((r) => r.id);
  const summary = { claimed: ids.length, sent: 0, failed: 0, skipped: 0, retried: 0 };
  for (const id of ids) {
    const [job] = await db.select().from(messageJobs).where(eq(messageJobs.id, id));
    if (!job) continue;
    let outcome: Outcome;
    try {
      outcome = await processJob(job);
    } catch (err) {
      // Erro interno antes/depois de enviar: tratar como incerto se já houve tentativa.
      console.error(`[fila] erro no job ${job.id}:`, err instanceof Error ? err.message : "erro");
      outcome = { status: "unknown", reason: "Erro interno durante o envio" };
    }
    await db
      .update(messageJobs)
      .set({
        status: outcome.status,
        reason: outcome.reason ?? null,
        scheduledFor: outcome.retryAt ?? job.scheduledFor,
        lockedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(messageJobs.id, job.id));
    if (outcome.status === "sent") summary.sent++;
    else if (outcome.status === "scheduled") summary.retried++;
    else if (outcome.status === "failed" || outcome.status === "unknown") summary.failed++;
    else summary.skipped++;
    if (outcome.status === "failed" || outcome.status === "unknown") {
      await audit(db, {
        scope: "system",
        action: `whatsapp.job_${outcome.status}`,
        companyId: job.companyId,
        targetType: "message_job",
        targetId: job.id,
        metadata: { event: job.event, reason: outcome.reason },
      });
    }
  }
  return summary;
}
