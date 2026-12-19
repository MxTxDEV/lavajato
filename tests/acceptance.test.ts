import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { messageJobs, messageLogs, payments } from "@/server/db/schema";
import { resolveTenantContext, type TenantContext } from "@/server/context";
import { availableSlots, changeStatus, createAppointment, getAppointment, listWeek, todayBoard } from "@/server/services/appointments";
import { cashSummary, recordPayment, refundPayment } from "@/server/services/cash";
import { manualMessage, saveAutomation, saveCredentials, verifyConnection } from "@/server/services/whatsapp";
import { processDueJobs } from "@/server/whatsapp/processor";
import { processWebhookPayload, signForTests, verifySignature } from "@/server/whatsapp/webhook";
import { acceptInvitation, getInvitationByToken } from "@/server/services/invitations";
import { inviteOwner } from "@/server/services/platform";
import { localDateKey } from "@/lib/time";
import { futureDate, idem, makeCompanyWithOwner, makeCustomer, makeService, makeSuperAdmin, tokenFromUrl } from "./helpers";

/**
 * Critério de aceite ponta a ponta (camada de serviço, banco real, provedor simulado):
 * Super Admin cria A e B → dono da A ativa convite → cadastra lavagem e cliente → agenda,
 * chegada, até Pronto → WhatsApp manual e automático (simulador) → entrega e Pix → caixa bate.
 */
describe("fluxo de aceite", () => {
  let ctxA: TenantContext;
  let companyAId: string;
  let appointmentId: string;
  let phoneNumberId: string;

  beforeAll(async () => {
    const admin = await makeSuperAdmin();
    const a = await makeCompanyWithOwner(admin, "lava-a-aceite");
    await makeCompanyWithOwner(admin, "lava-b-aceite");
    ctxA = a.ctx;
    companyAId = a.company.id;
  });

  it("convite é de uso único", async () => {
    const admin = await makeSuperAdmin();
    const { company } = await makeCompanyWithOwner(admin);
    const inv = await inviteOwner(admin, company.id, "segundo-dono@teste.local");
    const token = tokenFromUrl(inv.url);
    expect((await getInvitationByToken(token))?.state).toBe("valid");
    await acceptInvitation(token, { newAccount: { name: "Outro", password: "senha-forte-456" } });
    await expect(
      acceptInvitation(token, { newAccount: { name: "Outro", password: "senha-forte-456" } }),
    ).rejects.toThrow(/inválido|utilizado/);
    expect((await getInvitationByToken(token))?.state).toBe("accepted");
  });

  it("agenda, avança até Pronto, avisa (manual e automático), entrega e recebe Pix", async () => {
    const lavagem = await makeService(ctxA, "main");
    const { customer, vehicle } = await makeCustomer(ctxA, "(11) 98888-1234", true);

    // WhatsApp automático com provedor simulado
    phoneNumberId = "1234567890";
    await saveCredentials(ctxA, { phoneNumberId, wabaId: "99887766", accessToken: "SIMULADO-token-123456" });
    const v = await verifyConnection(ctxA);
    expect(v.ok).toBe(true);
    await saveAutomation(ctxA, "ready", {
      enabled: true,
      templateName: "lavajato_carro_pronto",
      templateLanguage: "pt_BR",
      bodyParams: ["cliente", "veiculo", "lava_jato"],
    });

    const date = futureDate();
    const { appointment } = await createAppointment(ctxA, {
      customerId: customer.id,
      vehicleId: vehicle!.id,
      date,
      time: "10:00",
      serviceIds: [lavagem.id],
      idempotencyKey: idem(),
    });
    appointmentId = appointment.id;
    expect(appointment.agreedTotalCents).toBe(5000); // porte médio

    for (const [from, to] of [
      ["scheduled", "arrived"],
      ["arrived", "washing"],
      ["washing", "ready"],
    ] as const) {
      await changeStatus(ctxA, appointmentId, to, { expectedFrom: from });
    }

    const manual = await manualMessage(ctxA, appointmentId, "ready");
    expect(manual.text).toBe("Oi, Maria! Seu Onix (ABC1D23) está pronto para retirada no Lava lava-a-aceite. 🚗✨");
    expect(manual.link.startsWith("https://wa.me/5511988881234?text=Oi%2C%20Maria!")).toBe(true);
    // abrir link não registra envio
    const logsBefore = await db.select().from(messageLogs).where(eq(messageLogs.appointmentId, appointmentId));
    expect(logsBefore).toHaveLength(0);

    const r = await processDueJobs();
    expect(r.sent).toBe(1);
    const [log] = await db.select().from(messageLogs).where(eq(messageLogs.appointmentId, appointmentId));
    expect(log.status).toBe("accepted");
    expect(log.simulated).toBe(true);

    // webhook assinado: entregue e lida; duplicado ignorado
    const payload = (status: string) => ({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: phoneNumberId },
                statuses: [{ id: log.providerMessageId, status, timestamp: "1765000000" }],
              },
            },
          ],
        },
      ],
    });
    const raw = JSON.stringify(payload("delivered"));
    expect(verifySignature(raw, signForTests(raw, "test-app-secret"))).toBe(true);
    expect(verifySignature(raw, signForTests(raw, "outro-segredo"))).toBe(false);
    expect(verifySignature(raw + " ", signForTests(raw, "test-app-secret"))).toBe(false);
    await processWebhookPayload(JSON.parse(raw));
    const dup = await processWebhookPayload(JSON.parse(raw));
    expect(dup.duplicates).toBe(1);
    await processWebhookPayload(payload("read"));
    await processWebhookPayload(payload("delivered")); // fora de ordem não regride
    const [log2] = await db.select().from(messageLogs).where(eq(messageLogs.id, log.id));
    expect(log2.status).toBe("read");

    // reenviar o mesmo evento não duplica
    await changeStatus(ctxA, appointmentId, "washing", { expectedFrom: "ready" });
    await changeStatus(ctxA, appointmentId, "ready", { expectedFrom: "washing" });
    expect((await processDueJobs()).sent).toBe(0);
    const jobs = await db.select().from(messageJobs).where(eq(messageJobs.appointmentId, appointmentId));
    expect(jobs).toHaveLength(1);

    await changeStatus(ctxA, appointmentId, "delivered", { expectedFrom: "ready" });
    // toque duplo: mesmo destino é idempotente
    await changeStatus(ctxA, appointmentId, "delivered", { expectedFrom: "ready" });

    const detail = await getAppointment(ctxA, appointmentId);
    expect(detail.history.map((h) => h.toStatus)).toEqual([
      "scheduled",
      "arrived",
      "washing",
      "ready",
      "washing",
      "ready",
      "delivered",
    ]);
    // Entregue não significa pago
    expect(detail.appointment.paidCents).toBe(0);
    const board = await todayBoard(ctxA);
    expect(board.pendingPayment?.some((p) => p.id === appointmentId)).toBe(true);

    const key = idem();
    await recordPayment(ctxA, appointmentId, { amountCents: 5000, method: "pix", idempotencyKey: key });
    await recordPayment(ctxA, appointmentId, { amountCents: 5000, method: "pix", idempotencyKey: key }); // clique duplo
    const pays = await db.select().from(payments).where(eq(payments.appointmentId, appointmentId));
    expect(pays).toHaveLength(1);

    const today = localDateKey(new Date(), ctxA.timezone);
    const summary = await cashSummary(ctxA, today, today);
    expect(summary.byMethod.pix).toBe(5000);
    expect(summary.net).toBe(5000);
    expect((await getAppointment(ctxA, appointmentId)).appointment.paidCents).toBe(5000);
  });

  it("pagamento parcial, bloqueio acima do saldo e estorno auditado", async () => {
    const lavagem = await makeService(ctxA, "main");
    const cera = await makeService(ctxA, "extra");
    const { customer, vehicle } = await makeCustomer(ctxA);
    const { appointment } = await createAppointment(ctxA, {
      customerId: customer.id,
      vehicleId: vehicle!.id,
      walkIn: true,
      serviceIds: [lavagem.id],
      extraIds: [cera.id],
      idempotencyKey: idem(),
    });
    expect(appointment.status).toBe("arrived");
    expect(appointment.agreedTotalCents).toBe(6500);

    const p1 = await recordPayment(ctxA, appointment.id, { amountCents: 3000, method: "cash", idempotencyKey: idem() });
    await expect(
      recordPayment(ctxA, appointment.id, { amountCents: 4000, method: "card", idempotencyKey: idem() }),
    ).rejects.toThrow(/acima do saldo/);
    await recordPayment(ctxA, appointment.id, { amountCents: 3500, method: "card", idempotencyKey: idem() });
    await expect(
      recordPayment(ctxA, appointment.id, { amountCents: 1, method: "pix", idempotencyKey: idem() }),
    ).rejects.toThrow(/quitado/);

    await refundPayment(ctxA, p1.id, { amountCents: 1000, reason: "Troco errado", idempotencyKey: idem() });
    await expect(
      refundPayment(ctxA, p1.id, { amountCents: 2500, reason: "Excesso", idempotencyKey: idem() }),
    ).rejects.toThrow(/estornável/);

    const all = await db.select().from(payments).where(eq(payments.appointmentId, appointment.id));
    expect(all).toHaveLength(3); // nada apagado
    const detail = await getAppointment(ctxA, appointment.id);
    expect(detail.appointment.paidCents).toBe(5500);

    const today = localDateKey(new Date(), ctxA.timezone);
    const s = await cashSummary(ctxA, today, today);
    expect(s.byMethod.cash).toBe(2000);
    expect(s.byMethod.card).toBe(3500);
    expect(s.refunded).toBe(1000);
    const [refundRow] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.appointmentId, appointment.id), eq(payments.kind, "refund")));
    expect(refundRow.refundOfId).toBe(p1.id);
  });

  it("reaproveita o contexto resolvido somente com vínculo ativo", async () => {
    const again = await resolveTenantContext(ctxA.userId, companyAId);
    expect(again.role).toBe("owner");
  });
});


it("mostra horários de remarcação sem disputar com a própria reserva e isola a semana por empresa", async () => {
  const admin = await makeSuperAdmin();
  const a = await makeCompanyWithOwner(admin);
  const b = await makeCompanyWithOwner(admin);
  const { customer, vehicle } = await makeCustomer(a.ctx, "(11) 98888-7753", false);
  const service = await makeService(a.ctx, "main");
  const date = futureDate();
  const { appointment } = await createAppointment(a.ctx, {
    customerId: customer.id, vehicleId: vehicle!.id, date, time: "10:00",
    serviceIds: [service.id], idempotencyKey: idem(),
  });
  expect(await availableSlots(a.ctx, date, service.durationMinutes)).not.toContain("10:00");
  expect(await availableSlots(a.ctx, date, 1, appointment.id)).toContain("10:00");
  expect(await availableSlots(b.ctx, date, 1, appointment.id)).toEqual([]);
  expect((await listWeek(a.ctx, date)).map(x=>x.id)).toContain(appointment.id);
  expect(await listWeek(b.ctx, date)).toEqual([]);
});

it("cadastra cliente e atendimento juntos, sem duplicar telefone nem deixar cadastro órfão", async () => {
  const admin = await makeSuperAdmin();
  const { ctx } = await makeCompanyWithOwner(admin);
  const other = await makeCompanyWithOwner(admin);
  const service = await makeService(ctx, "main");
  const date = futureDate();
  const first = {
    quickCustomer: { name: "Cliente rápido", phone: "(11) 98888-9221", address: "Rua Exemplo, 40", vehicleSize: "medium" as const },
    date, time: "10:00", serviceIds: [service.id], idempotencyKey: idem(),
  };
  const { searchCustomers, getCustomer, updateCustomer } = await import("@/server/services/customers");
  const { appointment } = await createAppointment(ctx, first);
  const profile = await getCustomer(ctx, appointment.customerId);
  expect(profile.customer.address).toBe("Rua Exemplo, 40");
  expect(profile.vehicles[0].model).toBe("Modelo não informado");
  expect(profile.consent).toBeNull();
  expect((await createAppointment(ctx, first)).appointment.id).toBe(appointment.id);
  await expect(createAppointment(ctx, { ...first, time:"14:00", idempotencyKey:idem() })).rejects.toThrow(/Já existe um cliente/);
  expect(await searchCustomers(other.ctx, "9221")).toEqual([]);
  await expect(createAppointment(ctx, {
    ...first, idempotencyKey:idem(), quickCustomer: { ...first.quickCustomer, name:"Cliente sem vaga", phone:"(11) 98888-9222" },
  })).rejects.toThrow();
  expect(await searchCustomers(ctx, "9222")).toEqual([]);
  await updateCustomer(ctx,appointment.customerId,{name:"Cliente atualizado",phone:first.quickCustomer.phone,address:"Rua Nova, 80"});
  expect((await getCustomer(ctx,appointment.customerId)).customer.address).toBe("Rua Nova, 80");
});
