import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "../db";
import {
  appointments,
  automations,
  companies,
  messageJobs,
  messageLogs,
  metaTemplates,
  whatsappConfigs,
} from "../db/schema";
import { decryptSecret } from "../crypto";
import { currentConsent } from "../services/customers";
import { audit } from "../audit";
import { getProvider } from ".";
import { templateValuesFor } from "./messages";
import { e164Digits } from "@/lib/phone";
import type { TemplateVariable } from "@/lib/message-template";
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
  if (!auto?.enabled || !auto.templateName || !auto.templateLanguage) {
    return { status: "skipped", reason: "Automação desligada" };
  }
  const [cfg] = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.companyId, job.companyId));
  if (!cfg || cfg.status !== "connected" || !cfg.phoneNumberId || !cfg.tokenCiphertext) {
    return { status: "skipped", reason: "WhatsApp não conectado" };
  }
  const [tpl] = await db
    .select()
    .from(metaTemplates)
    .where(
      and(
        eq(metaTemplates.companyId, job.companyId),
        eq(metaTemplates.name, auto.templateName),
        eq(metaTemplates.language, auto.templateLanguage),
      ),
    );
  if (!tpl || tpl.status !== "APPROVED") return { status: "skipped", reason: "Template não aprovado pela Meta" };
  if (tpl.bodyParamCount !== auto.bodyParams.length) {
    return { status: "skipped", reason: "Variáveis do template não conferem" };
  }

  const data = await templateValuesFor(db, job.companyId, job.appointmentId);
  if (!data) return { status: "cancelled", reason: "Atendimento não encontrado" };
  const consent = await currentConsent(db, job.companyId, data.customerId);
  if (consent?.status !== "granted") return { status: "skipped", reason: "Cliente sem autorização para mensagens automáticas" };

  const provider = getProvider();
  if (!provider) return { status: "skipped", reason: "Envio automático desativado no servidor" };

  let accessToken: string;
  try {
    accessToken = decryptSecret(cfg.tokenCiphertext);
  } catch {
    return { status: "failed", reason: "Credencial ilegível: salve o token novamente" };
  }

  const attempt = job.attempts + 1;
  await db.update(messageJobs).set({ attempts: attempt, updatedAt: new Date() }).where(eq(messageJobs.id, job.id));

  const result = await provider.sendTemplate(
    { phoneNumberId: cfg.phoneNumberId, accessToken },
    {
      to: e164Digits(data.phoneE164),
      templateName: auto.templateName,
      language: auto.templateLanguage,
      bodyParams: auto.bodyParams.map((v) => data.values[v as TemplateVariable] ?? ""),
    },
  );

  if (result.ok) {
    await db
      .insert(messageLogs)
      .values({
        companyId: job.companyId,
        jobId: job.id,
        appointmentId: job.appointmentId,
        phoneNumberId: cfg.phoneNumberId,
        providerMessageId: result.messageId,
        templateName: auto.templateName,
        status: "accepted",
        simulated: provider.name === "simulator",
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
