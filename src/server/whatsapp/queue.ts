import { and, eq, inArray, lt } from "drizzle-orm";
import type { DbOrTx } from "../db";
import { automations, messageJobs, whatsappConfigs } from "../db/schema";
import type { MessageEvent } from "@/lib/labels";

type ApptRef = { id: string; companyId: string; startsAt: Date; scheduleVersion: number };

export function dedupeKey(companyId: string, event: MessageEvent, appointmentId: string, version: number) {
  return `${companyId}:${event}:${appointmentId}:v${version}`;
}

/**
 * Enfileira um envio se a automação do evento estiver ligada.
 * Deduplicado por empresa+evento+atendimento+versão (ON CONFLICT DO NOTHING).
 * Consentimento, template e integração são revalidados na hora do envio.
 */
export async function enqueueEvent(
  tx: DbOrTx,
  appt: ApptRef,
  event: MessageEvent,
  scheduledFor: Date = new Date(),
) {
  const [auto] = await tx
    .select({ enabled: automations.enabled })
    .from(automations)
    .where(and(eq(automations.companyId, appt.companyId), eq(automations.event, event)));
  if (!auto?.enabled) return null;
  const [job] = await tx
    .insert(messageJobs)
    .values({
      companyId: appt.companyId,
      appointmentId: appt.id,
      event,
      appointmentVersion: appt.scheduleVersion,
      dedupeKey: dedupeKey(appt.companyId, event, appt.id, appt.scheduleVersion),
      scheduledFor,
    })
    .onConflictDoNothing({ target: messageJobs.dedupeKey })
    .returning();
  return job ?? null;
}

async function reminderLead(tx: DbOrTx, companyId: string) {
  const [cfg] = await tx
    .select({ lead: whatsappConfigs.reminderLeadMinutes })
    .from(whatsappConfigs)
    .where(eq(whatsappConfigs.companyId, companyId));
  return cfg?.lead ?? 120;
}

async function enqueueReminder(tx: DbOrTx, appt: ApptRef) {
  const lead = await reminderLead(tx, appt.companyId);
  const at = new Date(appt.startsAt.getTime() - lead * 60_000);
  // Se a antecedência já passou, a confirmação basta.
  if (at.getTime() > Date.now()) await enqueueEvent(tx, appt, "reminder", at);
}

/** Cancela envios ainda não processados de um atendimento (opcionalmente só de versões antigas). */
export async function cancelPendingJobs(
  tx: DbOrTx,
  appt: { id: string; companyId: string },
  reason: string,
  opts: { olderThanVersion?: number; events?: MessageEvent[] } = {},
) {
  await tx
    .update(messageJobs)
    .set({ status: "cancelled", reason, updatedAt: new Date() })
    .where(
      and(
        eq(messageJobs.companyId, appt.companyId),
        eq(messageJobs.appointmentId, appt.id),
        eq(messageJobs.status, "scheduled"),
        opts.olderThanVersion !== undefined ? lt(messageJobs.appointmentVersion, opts.olderThanVersion) : undefined,
        opts.events ? inArray(messageJobs.event, opts.events) : undefined,
      ),
    );
}

export async function onAppointmentCreated(tx: DbOrTx, appt: ApptRef & { walkIn: boolean }) {
  if (appt.walkIn) return;
  await enqueueEvent(tx, appt, "confirmation");
  await enqueueReminder(tx, appt);
}

export async function onAppointmentRescheduled(tx: DbOrTx, appt: ApptRef) {
  await cancelPendingJobs(tx, appt, "Atendimento remarcado", { olderThanVersion: appt.scheduleVersion });
  await enqueueEvent(tx, appt, "rescheduled");
  await enqueueReminder(tx, appt);
}

export async function onAppointmentCancelled(tx: DbOrTx, appt: ApptRef, notify: boolean) {
  await cancelPendingJobs(tx, appt, notify ? "Atendimento cancelado" : "Cliente não compareceu");
  if (notify) await enqueueEvent(tx, appt, "cancelled");
}

export async function onAppointmentReady(tx: DbOrTx, appt: ApptRef) {
  await enqueueEvent(tx, appt, "ready");
}

/** Saiu de "agendado" (chegou): lembrete pendente não faz mais sentido. */
export async function onAppointmentArrived(tx: DbOrTx, appt: ApptRef) {
  await cancelPendingJobs(tx, appt, "Cliente já chegou", { events: ["reminder"] });
}
