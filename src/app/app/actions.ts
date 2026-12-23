"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTenantAction } from "@/server/session";
import { runAction, str, type ActionResult } from "@/server/action";
import { isDateKey } from "@/lib/time";
import { invalid } from "@/server/errors";
import {
  auditAppointmentNote,
  availableSlots,
  changeStatus,
  createAppointment,
  rescheduleAppointment,
} from "@/server/services/appointments";
import { archiveBookingRequest, setPublicBooking } from "@/server/services/public-booking";
import { recordPayment, refundPayment } from "@/server/services/cash";
import { addVehicle, createCustomer, setConsent, updateCustomer, updateVehicle } from "@/server/services/customers";
import { createService, setServiceActive, updateService } from "@/server/services/catalog";
import { inviteAttendant, removeMember, revokeTeamInvitation, setMemberCash } from "@/server/services/team";
import { addBlock, removeBlock, updateBusinessHours, updateCompanyProfile } from "@/server/services/settings";
import {
  disconnectWhatsApp,
  retryJob,
  saveAutomation,
  saveCredentials,
  saveManualTemplate,
  saveReminderLead,
  syncTemplates,
  verifyConnection,
} from "@/server/services/whatsapp";
import {
  connectEvolution,
  disconnectEvolution,
  refreshEvolution,
  saveEvolutionAutomations,
} from "@/server/services/evolution";
import { processWebhookPayload } from "@/server/whatsapp/webhook";
import { providerMode } from "@/server/whatsapp";
import { kickQueue } from "@/server/whatsapp/kick";
import { parseBRLToCents } from "@/lib/money";
import type { AppointmentStatus, MessageEvent } from "@/lib/labels";
import { TEMPLATE_VARIABLES } from "@/lib/message-template";
import { db } from "@/server/db";
import { messageLogs } from "@/server/db/schema";
import { and, eq } from "drizzle-orm";

const STATUSES = ["scheduled", "arrived", "washing", "ready", "delivered", "cancelled", "no_show"] as const;

function cents(fd: FormData, key: string) {
  const v = parseBRLToCents(str(fd, key));
  if (v === null) throw invalid("Valor inválido. Ex.: 45,00");
  return v;
}

/* ---------------------------- Atendimentos --------------------------- */

export async function createAppointmentAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  let target: string | null = null;
  const res = await runAction(async () => {
    const ctx = await requireTenantAction();
    const walkIn = str(fd, "mode") === "walkin";
    const quick = str(fd, "clientMode") === "quick";
    const { appointment } = await createAppointment(ctx, {
      ...(quick ? { quickCustomer: {
        name: str(fd, "quickName"),
        phone: str(fd, "quickPhone"),
        address: str(fd, "quickAddress"),
        vehicleSize: str(fd, "quickVehicleSize") as "small" | "medium" | "large",
        vehicleModel: str(fd, "quickVehicleModel"),
        consent: fd.get("quickConsent") === "on",
      } } : { customerId: str(fd, "customerId"), vehicleId: str(fd, "vehicleId") }),
      date: walkIn ? undefined : str(fd, "date"),
      time: walkIn ? undefined : str(fd, "time"),
      serviceIds: fd.getAll("serviceIds").map(String),
      extraIds: fd.getAll("extraIds").map(String),
      notes: str(fd, "notes"),
      walkIn,
      idempotencyKey: str(fd, "idempotencyKey"),
    });
    kickQueue();
    target = `/app/atendimentos/${appointment.id}?novo=1`;
  });
  if (target) redirect(target);
  return res;
}

export async function slotsAction(date: string, duration: number, rescheduleId?: string): Promise<string[]> {
  const ctx = await requireTenantAction();
  if (!isDateKey(date) || !Number.isFinite(duration)) return [];
  return availableSlots(ctx, date, Math.max(duration, 15), rescheduleId);
}

export async function changeStatusAction(
  id: string,
  from: AppointmentStatus,
  to: AppointmentStatus,
  _p: unknown,
  fd?: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    if (!STATUSES.includes(to)) throw invalid("Status inválido.");
    await changeStatus(ctx, id, to, { expectedFrom: from, note: fd ? str(fd, "note") : undefined });
    kickQueue();
    revalidatePath("/app", "layout");
  });
}

export async function rescheduleAction(id: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await rescheduleAppointment(ctx, id, str(fd, "date"), str(fd, "time"));
    kickQueue();
    revalidatePath("/app", "layout");
  }, "Atendimento remarcado.");
}

export async function notesAction(id: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await auditAppointmentNote(ctx, id, str(fd, "notes"));
    revalidatePath(`/app/atendimentos/${id}`);
  }, "Observação salva.");
}

/* ------------------------------- Caixa ------------------------------- */

export async function paymentAction(appointmentId: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    const method = str(fd, "method");
    if (!["pix", "cash", "card"].includes(method)) throw invalid("Escolha a forma de pagamento.");
    await recordPayment(ctx, appointmentId, {
      amountCents: cents(fd, "amount"),
      method: method as "pix",
      note: str(fd, "note"),
      idempotencyKey: str(fd, "idempotencyKey"),
    });
    revalidatePath("/app", "layout");
  }, "Pagamento registrado.");
}

export async function refundAction(paymentId: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await refundPayment(ctx, paymentId, {
      amountCents: cents(fd, "amount"),
      reason: str(fd, "reason"),
      idempotencyKey: str(fd, "idempotencyKey"),
    });
    revalidatePath("/app", "layout");
  }, "Estorno registrado.");
}

/* ------------------------------ Clientes ----------------------------- */

export async function createCustomerAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  let target: string | null = null;
  const res = await runAction(async () => {
    const ctx = await requireTenantAction();
    const { customer } = await createCustomer(ctx, {
      name: str(fd, "name"),
      phone: str(fd, "phone"),
      notes: str(fd, "notes"),
      vehicle: { model: str(fd, "model"), size: str(fd, "size") as "small", plate: str(fd, "plate") },
      consent: fd.get("consent") === "on",
    });
    const next = str(fd, "next");
    const query = new URLSearchParams({ cliente: customer.id });
    const day = str(fd, "dia");
    if (isDateKey(day)) query.set("dia", day);
    if (str(fd, "modo") === "agenda") query.set("modo", "agenda");
    target = next === "atendimento" ? `/app/atendimentos/novo?${query}` : `/app/clientes/${customer.id}`;
  });
  if (target) redirect(target);
  return res;
}

export async function updateCustomerAction(id: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await updateCustomer(ctx, id, { name: str(fd, "name"), phone: str(fd, "phone"), notes: str(fd, "notes"), address: str(fd, "address") });
    revalidatePath(`/app/clientes/${id}`);
  }, "Cliente atualizado.");
}

export async function addVehicleAction(customerId: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await addVehicle(ctx, customerId, { model: str(fd, "model"), size: str(fd, "size") as "small", plate: str(fd, "plate") });
    revalidatePath(`/app/clientes/${customerId}`);
    revalidatePath(`/app/atendimentos/novo`);
  }, "Veículo adicionado.");
}

export async function updateVehicleAction(customerId: string, vehicleId: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await updateVehicle(ctx, vehicleId, { model: str(fd, "model"), size: str(fd, "size") as "small", plate: str(fd, "plate") });
    revalidatePath(`/app/clientes/${customerId}`);
  }, "Veículo atualizado.");
}

export async function consentAction(customerId: string, status: "granted" | "revoked", _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    const source = str(fd, "source").trim() || (status === "granted" ? "informado pelo cliente ao atendente" : "pedido do cliente");
    await setConsent(ctx, customerId, status, source);
    revalidatePath(`/app/clientes/${customerId}`);
  }, status === "granted" ? "Autorização registrada." : "Autorização revogada. Envios automáticos bloqueados.");
}

/* ------------------------------ Serviços ----------------------------- */

function serviceInput(fd: FormData) {
  return {
    name: str(fd, "name"),
    kind: (str(fd, "kind") === "extra" ? "extra" : "main") as "main" | "extra",
    durationMinutes: Number(str(fd, "durationMinutes") || 0),
    priceSmallCents: cents(fd, "priceSmall"),
    priceMediumCents: cents(fd, "priceMedium"),
    priceLargeCents: cents(fd, "priceLarge"),
  };
}

export async function createServiceAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await createService(ctx, serviceInput(fd));
    revalidatePath("/app/servicos");
  }, "Serviço criado.");
}

export async function updateServiceAction(id: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await updateService(ctx, id, serviceInput(fd));
    revalidatePath("/app/servicos");
  }, "Serviço atualizado. Atendimentos já marcados mantêm o preço combinado.");
}

export async function toggleServiceAction(id: string, active: boolean): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await setServiceActive(ctx, id, active);
    revalidatePath("/app/servicos");
  });
}

/* ------------------------------- Equipe ------------------------------ */

export async function inviteAttendantAction(_p: unknown, fd: FormData): Promise<ActionResult<{ url: string }>> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    const r = await inviteAttendant(ctx, { email: str(fd, "email"), canCash: fd.get("canCash") === "on" });
    revalidatePath("/app/equipe");
    return { url: r.url };
  }, "Convite criado. Envie o link para a pessoa.");
}

export async function memberCashAction(membershipId: string, canCash: boolean): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await setMemberCash(ctx, membershipId, canCash);
    revalidatePath("/app/equipe");
  });
}

export async function removeMemberAction(membershipId: string): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await removeMember(ctx, membershipId);
    revalidatePath("/app/equipe");
  }, "Pessoa removida da equipe.");
}

export async function revokeTeamInviteAction(invitationId: string): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await revokeTeamInvitation(ctx, invitationId);
    revalidatePath("/app/equipe");
  });
}

/* --------------------------- Configurações --------------------------- */

export async function profileAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await updateCompanyProfile(ctx, {
      name: str(fd, "name"),
      timezone: str(fd, "timezone"),
      capacity: Number(str(fd, "capacity")),
      slotMinutes: Number(str(fd, "slotMinutes")),
    });
    revalidatePath("/app", "layout");
  }, "Configurações salvas.");
}

export async function hoursAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    const rows = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
      weekday: d,
      isOpen: fd.get(`open-${d}`) === "on",
      open: str(fd, `start-${d}`) || "08:00",
      close: str(fd, `end-${d}`) || "18:00",
    }));
    await updateBusinessHours(ctx, rows);
    revalidatePath("/app/configuracoes");
    revalidatePath("/app/agenda");
  }, "Horários salvos.");
}

export async function addBlockAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await addBlock(ctx, {
      date: str(fd, "date"),
      start: str(fd, "start"),
      endDate: str(fd, "endDate"),
      end: str(fd, "end"),
      kind: str(fd, "kind"),
      allDay: fd.get("allDay") === "on",
      reason: str(fd, "reason"),
    });
    revalidatePath("/app/configuracoes");
    revalidatePath("/app/agenda");
  }, "Bloqueio adicionado.");
}

export async function removeBlockAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await removeBlock(ctx, id);
    revalidatePath("/app/configuracoes");
    revalidatePath("/app/agenda");
  });
}

/* ------------------------------ WhatsApp ----------------------------- */

export async function manualTemplateAction(event: MessageEvent, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await saveManualTemplate(ctx, event, str(fd, "body"));
    revalidatePath("/app/whatsapp");
  }, "Modelo salvo.");
}

export async function credentialsAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await saveCredentials(ctx, {
      phoneNumberId: str(fd, "phoneNumberId"),
      wabaId: str(fd, "wabaId"),
      accessToken: str(fd, "accessToken") || undefined,
    });
    revalidatePath("/app/whatsapp");
  }, "Credenciais salvas com segurança. Agora valide a conexão.");
}

export async function verifyAction(): Promise<ActionResult> {
  const r = await runAction(async () => {
    const ctx = await requireTenantAction();
    const res = await verifyConnection(ctx);
    revalidatePath("/app/whatsapp");
    if (!res.ok) throw invalid(`A Meta recusou a conexão: ${res.message}`);
    return res;
  }, "Conexão validada e templates sincronizados.");
  return r;
}

export async function syncTemplatesAction(): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await syncTemplates(ctx);
    revalidatePath("/app/whatsapp");
  }, "Templates sincronizados.");
}

export async function disconnectAction(): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await disconnectWhatsApp(ctx);
    revalidatePath("/app/whatsapp");
  }, "WhatsApp desconectado e credencial apagada.");
}

export async function automationAction(event: MessageEvent, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    const [templateName, templateLanguage] = str(fd, "template").split("|");
    const params = fd
      .getAll("param")
      .map(String)
      .filter((p) => p !== "");
    if (params.some((p) => !(TEMPLATE_VARIABLES as readonly string[]).includes(p))) throw invalid("Variável inválida.");
    await saveAutomation(ctx, event, {
      enabled: fd.get("enabled") === "on",
      templateName: templateName || undefined,
      templateLanguage: templateLanguage || undefined,
      bodyParams: params as (typeof TEMPLATE_VARIABLES)[number][],
    });
    revalidatePath("/app/whatsapp");
  }, "Automação salva.");
}

/* Evolution API: conexão por QR Code. */

export async function evolutionConnectAction(): Promise<ActionResult<{ connected: boolean; image?: string }>> {
  return runAction(async () => connectEvolution(await requireTenantAction()));
}

export async function evolutionStatusAction(): Promise<ActionResult<{ connected: boolean }>> {
  return runAction(async () => refreshEvolution(await requireTenantAction()));
}

export async function evolutionDisconnectAction(): Promise<ActionResult> {
  return runAction(async () => {
    await disconnectEvolution(await requireTenantAction());
    revalidatePath("/app/whatsapp");
  }, "WhatsApp desconectado.");
}

export async function evolutionAutomationsAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await saveEvolutionAutomations(await requireTenantAction(), fd.getAll("event").map(String));
    revalidatePath("/app/whatsapp");
  }, "Mensagens automáticas salvas.");
}

export async function reminderLeadAction(_p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await saveReminderLead(ctx, Number(str(fd, "minutes")));
    revalidatePath("/app/whatsapp");
  }, "Antecedência salva. Vale para os próximos agendamentos.");
}

export async function retryJobAction(jobId: string, _p: unknown, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    await retryJob(ctx, jobId, fd.get("confirmUnknown") === "1");
    kickQueue();
    revalidatePath("/app", "layout");
  }, "Envio colocado na fila novamente.");
}

/** Só no simulador: gera um evento de status como se viesse do webhook da Meta. */
export async function simulateStatusAction(logId: string, status: "delivered" | "read" | "failed"): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    if (providerMode() !== "simulator") throw invalid("Disponível apenas no simulador.");
    const [log] = await db
      .select()
      .from(messageLogs)
      .where(and(eq(messageLogs.id, logId), eq(messageLogs.companyId, ctx.companyId), eq(messageLogs.simulated, true)));
    if (!log) throw invalid("Mensagem simulada não encontrada.");
    await processWebhookPayload({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: log.phoneNumberId },
                statuses: [
                  {
                    id: log.providerMessageId,
                    status,
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    errors: status === "failed" ? [{ code: 131026, title: "Falha simulada" }] : undefined,
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    revalidatePath("/app", "layout");
  });
}

export async function publicBookingSettingsAction(_p: unknown,fd: FormData): Promise<ActionResult> {
  return runAction(async ()=>{
    const ctx=await requireTenantAction();
    await setPublicBooking(ctx,fd.get("enabled")==="on");
    revalidatePath("/app/configuracoes");
    revalidatePath("/app/agenda");
  },"Link de agendamento atualizado.");
}
export async function archiveBookingRequestAction(id:string): Promise<ActionResult> {
  return runAction(async ()=>{
    await archiveBookingRequest(await requireTenantAction(),id);
    revalidatePath("/app/agenda");
  },"Solicitação arquivada.");
}
